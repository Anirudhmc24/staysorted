"use server";
import { randomUUID as id } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { asSystem, DEPARTMENTS, type Q } from "@/lib/db";
import * as auth from "@/lib/auth";
import { attempt, checkJoined, date, guestDetails, int, money, oneOf, phone, str, time, UserError, uuid, type Result } from "@/lib/input";
import { addDays, niceDate, ordinal, today } from "@/lib/calc";
import { code, hashSecret, seal, sha } from "@/lib/crypto";
import { BOTH, one, run } from "@/lib/run";
import { syncRent } from "@/lib/billing";
import { guestAccount } from "@/lib/payments";

const prop = async (q: Q, f: FormData) => one(await q("select * from app.properties where id=$1", [uuid(f, "property_id", "a PG")]), "PG");
const guest = async (q: Q, f: FormData) => {
  const g = one(await q("select * from app.guests where id=$1", [uuid(f, "guest_id")]), "guest");
  if (g.left_on) throw new UserError("This guest has already checked out."); return g;
};

export async function login(f: FormData) {
  return attempt(async () => {
    const s = await auth.verifyPassword(str(f, "email", "your email"), str(f, "password", "your password", 100));
    if (!s) throw new UserError("That email and password do not match. Ask your owner to reset it if you have forgotten.");
    await auth.startSession(s);
    redirect(s.role === "admin" ? "/admin" : "/today");
  });
}
export async function logout() { (await cookies()).delete("staff"); redirect("/login"); }
export async function choosePg(f: FormData) {
  const v = String(f.get("pg") ?? ""); const c = await cookies();
  if (/^[0-9a-f-]{36}$/.test(v)) c.set("pg", v, auth.cookieOpts(365)); else c.delete("pg");
  revalidatePath("/", "layout");
}
export async function changePassword(f: FormData) {
  return attempt(async () => {
    const me = await auth.requireStaff("admin", "owner", "manager");
    if (!(await auth.verifyPassword(me.email, str(f, "current", "your current password", 100)))) throw new UserError("Your current password is not right.");
    await auth.setPassword(me.id, String(f.get("password") ?? ""));
    await auth.startSession({ id: me.id, session_version: me.session_version + 1 });
    return { ok: "Password changed. Other devices are signed out." };
  });
}

/* Guests */
const guestFields = (f: FormData) => [...guestDetails(f), money(f, "rent", "the monthly rent")];
export async function admit(f: FormData) {
  let gid = "";
  const r = await run(BOTH, async (q) => {
    const bed = one(await q("select b.* from app.beds b where b.id=$1 and b.active", [uuid(f, "bed_id", "a bed")]), "bed");
    const joined = date(f, "joined_on", "the joining date"), from = date(f, "billing_from", "when rent starts"), deposit = money(f, "deposit", "the deposit", 0);
    if (joined > addDays(today(), 60)) throw new UserError("Choose a joining date within the next 60 days.");
    if (from < joined) throw new UserError("Rent cannot start before the joining date.");
    if (from < addDays(today(), -370)) throw new UserError("Rent can start up to a year ago. For older stays, choose a later date and add old dues separately.");
    gid = id();
    await q(`insert into app.guests (name,phone,secondary_name,secondary_relation,secondary_phone,home_address,id_type,id_last4,rent_paise,id,business_id,property_id,bed_id,deposit_paise,joined_on,billing_from,must_sign,sign_first)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,(select id from app.undertakings where property_id=$12 order by version desc limit 1),true)`, [...guestFields(f), gid, bed.business_id, bed.property_id, bed.id, deposit, joined, from]);
    if (deposit) await q("insert into app.charges (id,business_id,property_id,guest_id,kind,label,amount_paise,due_on) values ($1,$2,$3,$4,'deposit','Security deposit',$5,$6)", [id(), bed.business_id, bed.property_id, gid, deposit, joined]);
    await syncRent(q, [bed.property_id], { guestId: gid });
  });
  if (r.error) return r;
  redirect(`/guests/${gid}?new=1`);
}
export async function updateGuest(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f);
    await q("update app.guests set name=$1,phone=$2,secondary_name=$3,secondary_relation=$4,secondary_phone=$5,home_address=$6,id_type=$7,id_last4=$8,rent_paise=$9 where id=$10", [...guestFields(f), g.id]);
    return { ok: "Details saved. A rent change applies from the next rent not yet listed." };
  });
}
export async function moveBed(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f), bed = one(await q("select * from app.beds where id=$1 and active and property_id=$2", [uuid(f, "bed_id", "a bed"), g.property_id]), "bed");
    await q("update app.guests set bed_id=$2 where id=$1", [g.id, bed.id]); return { ok: "Guest moved." };
  });
}
export async function setLink(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f), how = oneOf(f, "how", ["replace", "off", "on"]);
    await q("update app.guests set link_active=$2, link_version=link_version+$3 where id=$1", [g.id, how !== "off", how === "replace" ? 1 : 0]);
    return { ok: how === "off" ? "Link switched off." : how === "on" ? "Link switched on." : "New link made. The old one no longer works." };
  });
}
export async function checkout(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f), on = today();
    if (g.joined_on > on) throw new UserError("This guest has not joined yet.");
    await syncRent(q, [g.property_id], { guestId: g.id, endOn: on });
    await q("update app.notices set status='withdrawn' where guest_id=$1 and status='pending'", [g.id]);
    await q("update app.requests set status='cancelled' where guest_id=$1 and status in ('new','in progress')", [g.id]);
    await q("update app.guests set left_on=$2, link_active=false where id=$1", [g.id, on]);
    return { ok: "Checked out. The bed is now vacant." };
  });
}

/* Money */
export async function recordCash(f: FormData) {
  return run(BOTH, async (q, me) => {
    const g = one(await q("select * from app.guests where id=$1", [uuid(f, "guest_id")]), "guest");
    const amount = money(f, "amount", "the amount"), on = date(f, "paid_on", "the payment date"), balance = (await guestAccount(q, g.id)).balance;
    if (on > today()) throw new UserError("The payment date cannot be in the future.");
    if (amount > balance && f.get("advance") !== "on") throw new UserError("That is more than this guest owes. Tick the advance box if this is correct.");
    await q("insert into app.payments (id,business_id,property_id,guest_id,amount_paise,method,status,paid_on,recorded_by,note) values ($1,$2,$3,$4,$5,'cash','paid',$6,$7,$8)",
      [id(), g.business_id, g.property_id, g.id, amount, on, me.id, str(f, "note", "the note", 200, false)]);
    return { ok: "Cash recorded." };
  });
}
export async function voidCash(f: FormData) {
  return run(BOTH, async (q, me) => {
    const reason = str(f, "reason", "the reason", 200);
    // No "returning" here: once voided, the row is outside the set staff may change again.
    one(await q("select id from app.payments where id=$1 and method='cash' and voided_at is null", [uuid(f, "payment_id")]), "cash entry");
    await q("update app.payments set voided_at=now(), voided_by=$2, void_reason=$3 where id=$1", [uuid(f, "payment_id"), me.id, reason]);
    return { ok: "Entry cancelled. It stays in the history." };
  });
}
export async function addCharge(f: FormData) {
  return run(BOTH, async (q) => {
    const g = one(await q("select * from app.guests where id=$1", [uuid(f, "guest_id")]), "guest");
    await q("insert into app.charges (id,business_id,property_id,guest_id,kind,label,amount_paise,due_on) values ($1,$2,$3,$4,'other',$5,$6,$7)",
      [id(), g.business_id, g.property_id, g.id, str(f, "label", "what it is for", 100), money(f, "amount", "the amount"), date(f, "due_on", "the due date")]);
    return { ok: "Charge added." };
  });
}
export async function removeCharge(f: FormData) {
  return run(BOTH, async (q) => { one(await q("delete from app.charges where id=$1 and kind='other' returning id", [uuid(f, "charge_id")]), "charge"); return { ok: "Charge removed." }; });
}

/* Requests, notice, feedback, rules */
export async function addRequest(f: FormData) {
  return run(BOTH, async (q) => {
    const r = one(await q("select * from app.rooms where id=$1 and active", [uuid(f, "room_id", "a room")]), "room");
    await q("insert into app.requests (id,business_id,property_id,room_id,category,department,details) values ($1,$2,$3,$4,$5,$6,$7)",
      [id(), r.business_id, r.property_id, r.id, oneOf(f, "category", ["Food", "Room cleaning", "Maintenance", "Other"] as const, "a type"), oneOf(f, "department", DEPARTMENTS, "a department"), str(f, "details", "the details", 500)]);
    return { ok: "Request added." };
  });
}
export async function updateRequest(f: FormData) {
  return run(BOTH, async (q) => {
    const r = one(await q("select * from app.requests where id=$1", [uuid(f, "request_id")]), "request");
    const status = oneOf(f, "status", ["new", "in progress", "done", "cancelled"] as const, "a status"), who = String(f.get("assign") ?? "");
    let dep = r.department, worker: string | null = null;
    if (DEPARTMENTS.includes(who)) dep = who;
    else { const w = one(await q("select * from app.workers where id=$1 and property_id=$2", [uuid(f, "assign", "who does this"), r.property_id]), "worker"); worker = w.id; dep = w.department; }
    await q("update app.requests set status=$2, department=$3, worker_id=$4, done_at=case when $2='done' then coalesce(done_at,now()) end, done_by=case when $2='done' then done_by end where id=$1", [r.id, status, dep, worker]);
    return { ok: "Request updated." };
  });
}
export async function decideNotice(f: FormData) {
  return run(BOTH, async (q, me) => {
    const yes = oneOf(f, "decision", ["confirm", "decline"]) === "confirm";
    const n = one(await q("update app.notices set status=$2, decided_by=$3 where id=$1 and status='pending' returning *", [uuid(f, "notice_id"), yes ? "confirmed" : "declined", me.id]), "notice");
    if (yes) { await q("update app.guests set expected_vacate_on=$2 where id=$1", [n.guest_id, n.leaving_on]); await syncRent(q, [n.property_id], { guestId: n.guest_id }); }
    return { ok: yes ? "Notice confirmed. The bed shows as vacating soon." : "Notice declined." };
  });
}
export async function setLeaving(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f), clear = f.get("clear") === "1", d = clear ? null : date(f, "leaving_on", "the leaving date");
    if (d && d < today()) throw new UserError("Choose today or a later date.");
    await q("update app.guests set expected_vacate_on=$2 where id=$1", [g.id, d]);
    await syncRent(q, [g.property_id], { guestId: g.id });
    return { ok: d ? `Leaving date set to ${niceDate(d)}.` : "Leaving date removed." };
  });
}
export async function setFeedback(f: FormData) {
  return run(BOTH, async (q) => { await q("update app.feedback set status=$2 where id=$1", [uuid(f, "feedback_id"), oneOf(f, "status", ["new", "looking into it", "resolved"])]); return { ok: "Status saved." }; });
}
/* Undertaking: the draft can be edited; the database refuses any change to a published version. */
export async function saveDraft(f: FormData) {
  return run(["owner"], async (q) => {
    const p = await prop(q, f), lines = str(f, "rules", "the rules", 12000).split("\n").map((x) => x.trim()).filter(Boolean).join("\n");
    await q(`insert into app.undertaking_drafts (property_id,business_id,rules,declaration,notice_days) values ($1,$2,$3,$4,$5)
      on conflict (property_id) do update set rules=excluded.rules, declaration=excluded.declaration, notice_days=excluded.notice_days, updated_at=clock_timestamp()`, [p.id, p.business_id, lines, str(f, "declaration", "the declaration", 2000), int(f, "notice_days", "notice days", 0, 180)]);
    return { ok: "Draft saved. Check it, then publish." };
  });
}
export async function publishUndertaking(f: FormData) {
  return run(["owner"], async (q) => {
    const all = oneOf(f, "who", ["new", "everyone"] as const, "who it applies to") === "everyone", [r] = await q("select app.publish_undertaking($1,$2,$3) r", [uuid(f, "property_id", "a PG"), all, str(f, "seen", "the draft", 60)]);
    const why = ({ denied: "Only the owner can publish.", "no draft": "Save the draft first.", stale: "The draft has changed since you opened this page. Refresh, check it again, then publish.", same: "This is the same as the version already in use." } as Record<string, string>)[r.r]; if (why) throw new UserError(why);
    return { ok: `Version ${r.r} is published. ${all ? "Current guests will be asked to sign it." : "Guests who join from now on will sign it."}` };
  });
}

/* Join links */
const invite = async (q: Q, bed: any, v: { phone: string; rent: number; deposit: number; kind: string; joined: string | null }) => {
  const [free] = await q("select 1 from app.beds b where b.id=$1 and b.active and not exists (select 1 from app.guests g where g.bed_id=b.id and g.left_on is null)", [bed.id]); if (!free) throw new UserError("That bed is taken. Choose another.");
  await q("update app.invites set cancelled_at=now() where bed_id=$1 and used_at is null and cancelled_at is null", [bed.id]);
  await q("insert into app.invites (id,business_id,property_id,bed_id,phone,rent_paise,deposit_paise,kind,joined_on,expires_on) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id(), bed.business_id, bed.property_id, bed.id, v.phone, v.rent, v.deposit, v.kind, v.joined, addDays(today(), 14)]);
};
const KINDS = ["new", "staying next", "staying now"] as const;
export async function sendInvite(f: FormData) {
  const r = await run(BOTH, async (q) => {
    const bed = one(await q("select * from app.beds where id=$1", [uuid(f, "bed_id", "a bed")]), "bed"), joined = f.get("joined_on") ? date(f, "joined_on", "the joining date") : null, kind = oneOf(f, "kind", KINDS, "new or already staying");
    checkJoined(joined, kind);
    await invite(q, bed, { phone: f.get("phone") ? phone(f, "phone", "the guest") : "", rent: money(f, "rent", "the monthly rent"), deposit: money(f, "deposit", "the deposit", 0), kind, joined });
  });
  if (r.error) return r; redirect("/admission?ready=1#links");
}
export async function inviteAll(f: FormData) {
  let made = 0;
  const r = await run(BOTH, async (q) => {
    const p = await prop(q, f), kind = oneOf(f, "kind", ["staying next", "staying now"] as const, "the first rent to collect"); let n = 0;
    const beds = await q("select b.*, r.sharing from app.beds b join app.rooms r on r.id=b.room_id where b.property_id=$1 and b.active and not exists (select 1 from app.guests g where g.bed_id=b.id and g.left_on is null) and not exists (select 1 from app.invites i where i.bed_id=b.id and i.used_at is null and i.cancelled_at is null and i.expires_on>=$2)", [p.id, today()]);
    for (const b of beds) { if (!f.get(`rent-${b.sharing}`)) continue; await invite(q, b, { phone: "", rent: money(f, `rent-${b.sharing}`, "the rent"), deposit: 0, kind, joined: null }); n++; }
    if (!n) throw new UserError("No links were made. Enter a rent for at least one type, and check that some beds are vacant."); made = n;
  });
  if (r.error) return r; redirect(`/admission?ready=${made}#links`);
}
export async function cancelInvite(f: FormData) { return run(BOTH, async (q) => { one(await q("update app.invites set cancelled_at=now() where id=$1 and used_at is null and cancelled_at is null returning id", [uuid(f, "invite_id")]), "link"); return { ok: "Link cancelled." }; }); }
export async function changeJoining(f: FormData) {
  return run(BOTH, async (q) => {
    const g = await guest(q, f), joined = date(f, "joined_on", "the joining date"), from = date(f, "billing_from", "when rent starts");
    if (joined > addDays(today(), 60)) throw new UserError("Choose a joining date within the next 60 days."); if (from < joined) throw new UserError("Rent cannot start before the joining date."); if (from < addDays(today(), -370)) throw new UserError("Rent can start up to a year ago.");
    if ((await q("select count(distinct base_rent_paise)::int n from app.charges where guest_id=$1 and kind='rent'", [g.id]))[0].n > 1) throw new UserError("This guest's rent has changed over time, so the date cannot be moved here. Add or remove a charge instead.");
    await q("update app.guests set joined_on=$2, billing_from=$3 where id=$1", [g.id, joined, from]); await q("delete from app.charges where guest_id=$1 and kind='rent'", [g.id]); await syncRent(q, [g.property_id], { guestId: g.id });
    return { ok: `Joining date saved. Rent falls on the ${ordinal(+joined.slice(8))} of each month.` };
  });
}

/* Setup */
export async function saveProperty(f: FormData) {
  return run(["owner"], async (q, me) => {
    const old = f.get("property_id") ? await prop(q, f) : null, fixed = old && (await q("select 1 from app.undertakings where property_id=$1 limit 1", [old.id])).length; // once published, the undertaking sets the notice period
    const v = [str(f, "name", "the PG name", 80), str(f, "address", "the address", 300, false), fixed ? old.notice_days : int(f, "notice_days", "notice days", 0, 180), int(f, "rent_grace_days", "days to pay", 0, 15), time(f, "breakfast_from"), time(f, "lunch_from"), time(f, "dinner_from")];
    if (old) await q("update app.properties set name=$1,address=$2,notice_days=$3,rent_grace_days=$4,breakfast_from=$5,lunch_from=$6,dinner_from=$7 where id=$8", [...v, old.id]);
    else await q("insert into app.properties (name,address,notice_days,rent_grace_days,breakfast_from,lunch_from,dinner_from,id,business_id,feedback_code) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [...v, id(), me.business_id, code(10)]);
    return { ok: "PG saved." };
  });
}
export async function addRoom(f: FormData) {
  return run(BOTH, async (q) => {
    const p = await prop(q, f), sharing = int(f, "sharing", "beds", 1, 12), floor = int(f, "floor", "a floor", 0, 60), first = str(f, "name", "the room number", 20), count = int(f, "count", "how many rooms", 1, 30), num = /^(.*?)(\d+)$/.exec(first);
    if (count > 1 && !num) throw new UserError("To add several rooms, the first room needs a number, like 101 or A1.");
    // 101 is followed by 102; A01 by A02.
    const names = [...Array(count)].map((_, i) => (count > 1 && num ? num[1] + String(Number(num[2]) + i).padStart(num[2].length, "0") : first));
    const taken = await q("select name from app.rooms where property_id=$1 and active and lower(name)=any($2::text[]) order by name", [p.id, names.map((n) => n.toLowerCase())]);
    if (taken.length) throw new UserError(`Room ${taken.map((r) => r.name).join(", ")} already exists. Nothing was added.`);
    for (const name of names) {
      const room = id(); await q("insert into app.rooms (id,business_id,property_id,name,floor,sharing) values ($1,$2,$3,$4,$5,$6)", [room, p.business_id, p.id, name, floor, sharing]);
      await q("insert into app.beds (id,business_id,property_id,room_id,label) select gen_random_uuid(),$1,$2,$3,chr(64+n) from generate_series(1,$4::int) n", [p.business_id, p.id, room, sharing]);
    }
    return { ok: count > 1 ? `Rooms ${names[0]} to ${names[count - 1]} added, ${count * sharing} beds in all.` : "Room added." };
  });
}
export async function removeRoom(f: FormData) {
  return run(BOTH, async (q) => {
    const r = uuid(f, "room_id");
    if ((await q("select 1 from app.guests g join app.beds b on b.id=g.bed_id where b.room_id=$1 and g.left_on is null", [r])).length) throw new UserError("Someone is staying in this room. Move or check them out first.");
    await q("update app.beds set active=false where room_id=$1", [r]); await q("update app.rooms set active=false where id=$1", [r]);
    return { ok: "Room removed." };
  });
}
const pin = (f: FormData) => { const v = String(f.get("pin") ?? ""); if (!/^\d{4}$/.test(v)) throw new UserError("Enter a 4-digit PIN."); return hashSecret(v); };
export async function addWorker(f: FormData) {
  return run(BOTH, async (q) => {
    const p = await prop(q, f);
    await q("insert into app.workers (id,business_id,property_id,name,phone,department,pin_hash) values ($1,$2,$3,$4,$5,$6,$7)", [id(), p.business_id, p.id, str(f, "name", "the worker's name", 80), phone(f, "phone", "the worker"), oneOf(f, "department", DEPARTMENTS, "a department"), pin(f)]);
    return { ok: "Worker added." };
  });
}
export async function editWorker(f: FormData) {
  return run(BOTH, async (q) => {
    const w = uuid(f, "worker_id");
    if (oneOf(f, "how", ["pin", "remove"]) === "pin") { await q("update app.workers set pin_hash=$2, failed_pins=0, locked_until=null where id=$1", [w, pin(f)]); return { ok: "PIN changed." }; }
    await q("update app.requests set worker_id=null where worker_id=$1 and status in ('new','in progress')", [w]);
    await q("update app.workers set active=false where id=$1", [w]); return { ok: "Worker removed." };
  });
}
export async function addRoutine(f: FormData) {
  return run(BOTH, async (q) => {
    const p = await prop(q, f), days = f.getAll("days").map(Number).filter((d) => d >= 0 && d <= 6);
    if (!days.length) throw new UserError("Choose at least one day.");
    await q("insert into app.routine_tasks (id,business_id,property_id,title,department,days) values ($1,$2,$3,$4,$5,$6::int[])", [id(), p.business_id, p.id, str(f, "title", "the task", 120), oneOf(f, "department", DEPARTMENTS, "a department"), days]);
    return { ok: "Task added." };
  });
}
export async function removeRoutine(f: FormData) { return run(BOTH, async (q) => { await q("update app.routine_tasks set active=false where id=$1", [uuid(f, "task_id")]); return { ok: "Task removed." }; }); }
export async function addTablet(f: FormData) {
  return run(BOTH, async (q) => {
    const p = await prop(q, f), c = code(8);
    await q("insert into app.tablets (id,business_id,property_id,name,code_hash,code_expires_at) values ($1,$2,$3,$4,$5,now()+interval '15 minutes')", [id(), p.business_id, p.id, str(f, "name", "a name for the tablet", 60), sha(c)]);
    return { ok: `On the tablet, open /tablet and enter ${c.slice(0, 4)} ${c.slice(4)}. The code works once, for 15 minutes.` };
  });
}
export async function removeTablet(f: FormData) { return run(BOTH, async (q) => { await q("update app.tablets set revoked=true, code_hash=null where id=$1", [uuid(f, "tablet_id")]); return { ok: "Tablet disconnected." }; }); }

/* Owner only */
async function addStaff(q: Q, f: FormData, business: string, role: "owner" | "manager", save: (staffId: string) => Promise<void>) {
  const email = str(f, "email", "their email", 200).toLowerCase(), name = str(f, "staff_name", "their name", 80), password = auth.checkPassword(String(f.get("password") ?? ""));
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new UserError("Enter a full email address.");
  const authId = await auth.createLogin(email, password), s = id();
  try { await q("insert into app.staff (id,business_id,auth_id,email,name,role) values ($1,$2,$3,$4,$5,$6)", [s, business, authId, email, name, role]); await save(s); }
  catch (e) { await auth.removeLogin(authId); throw e; }
  return { s, password, live: authId !== null };
}
export async function addManager(f: FormData) {
  let made: Awaited<ReturnType<typeof addStaff>> | undefined;
  const r = await run(["owner"], async (q, me) => {
    const pgs = f.getAll("pgs").map(String); if (!pgs.length) throw new UserError("Choose at least one PG.");
    made = await addStaff(q, f, me.business_id, "manager", async (s) => { for (const p of pgs) await q("insert into app.staff_properties values ($1,$2,$3)", [s, p, me.business_id]); });
    return { ok: "Manager added. Share their email and password with them privately." };
  });
  if (r.ok && made && !made.live) await auth.setPassword(made.s, made.password);
  return r;
}
export async function editManager(f: FormData) {
  const how = String(f.get("how")), sid = String(f.get("staff_id"));
  const r = await run(["owner"], async (q, me) => {
    const s = one(await q("select * from app.staff where id=$1 and role='manager'", [uuid(f, "staff_id")]), "manager");
    if (how === "pgs") { const pgs = f.getAll("pgs").map(String); await q("delete from app.staff_properties where staff_id=$1", [s.id]); for (const p of pgs) await q("insert into app.staff_properties values ($1,$2,$3)", [s.id, p, me.business_id]); return { ok: "Access saved." }; }
    if (how === "active") { await q("update app.staff set active=not active, session_version=session_version+1 where id=$1", [s.id]); return { ok: s.active ? "Login switched off." : "Login switched on." }; }
    return { ok: "Password reset. They are signed out everywhere." };
  });
  if (r.ok && how === "password") return attempt(async () => { await auth.setPassword(sid, String(f.get("password") ?? "")); return r; });
  return r;
}
export async function saveBusiness(f: FormData) {
  return run(["owner"], async (q, me) => {
    const file = f.get("logo"); let logo: string | null = null;
    if (file instanceof File && file.size) {
      if (file.size > 200_000) throw new UserError("Choose a logo smaller than 200 KB.");
      const b = Buffer.from(await file.arrayBuffer());
      const type = b.subarray(0, 4).toString("hex") === "89504e47" ? "png" : b.subarray(0, 3).toString("hex") === "ffd8ff" ? "jpeg" : b.subarray(8, 12).toString() === "WEBP" ? "webp" : null;
      if (!type) throw new UserError("Choose a PNG, JPG or WebP image.");
      logo = `data:image/${type};base64,${b.toString("base64")}`;
    }
    await q("update app.businesses set name=$2, logo=coalesce($3,logo) where id=$1", [me.business_id, str(f, "name", "the business name", 80), logo]);
    return { ok: "Business details saved." };
  });
}
export async function savePaymentAccount(f: FormData) {
  return run(["owner"], async (q, me) => {
    const k = str(f, "key_id", "the key ID", 60); if (!/^rzp_(test|live)_\w+$/.test(k)) throw new UserError("The key ID starts with rzp_test_ or rzp_live_.");
    await q("insert into app.payment_accounts values ($1,$2,$3,$4) on conflict (business_id) do update set key_id=excluded.key_id, key_secret_enc=excluded.key_secret_enc, webhook_secret_enc=excluded.webhook_secret_enc",
      [me.business_id, k, seal(str(f, "key_secret", "the key secret", 200)), seal(str(f, "webhook_secret", "the webhook secret", 200))]);
    return { ok: k.includes("live") ? "Live payments connected." : "Test payments connected. No real money will move." };
  });
}

/* Platform admin */
export async function addBusiness(f: FormData) {
  let business = "";
  let made: Awaited<ReturnType<typeof addStaff>> | undefined;
  const r = await run(["admin"], async (q) => {
    const b = id(); await q("insert into app.businesses (id,name,phone) values ($1,$2,$3)", [b, str(f, "name", "the business name", 80), phone(f, "phone", "the business")]);
    made = await addStaff(q, f, b, "owner", async () => {}); business = b;
    return { ok: "Business added. Share the owner's email and password with them privately." };
  });
  if (r.ok && made && !made.live) await auth.setPassword(made.s, made.password);
  if (r.ok && made && f.get("sample") === "on") { const { seed } = await import("@/lib/seed"), staff = made.s; return attempt(async () => { await asSystem((q) => seed(q, { business, staff })); return { ok: "Business added with sample PGs, guests and a menu." }; }); }
  return r;
}
export async function toggleBusiness(f: FormData) { return run(["admin"], async (q) => { const [b] = await q("update app.businesses set suspended=not suspended where id=$1 returning suspended", [uuid(f, "business_id")]); return { ok: b?.suspended ? "Business suspended." : "Business active again." }; }); }
export async function resetOwner(f: FormData) {
  const r = await run(["admin"], async (q) => { one(await q("select id from app.staff where id=$1 and role='owner'", [uuid(f, "staff_id")]), "owner"); return { ok: "Password reset." }; });
  return r.ok ? attempt(async () => { await auth.setPassword(String(f.get("staff_id")), String(f.get("password") ?? "")); return r; }) : r;
}
