"use server";
import { randomUUID as id } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { as, asSystem, isDemo } from "@/lib/db";
import { cookieOpts, currentTablet, requireGuest } from "@/lib/auth";
import { signature } from "@/lib/input"; import { attempt, checkJoined, date, guestDetails, int, money, oneOf, str, UserError, uuid } from "@/lib/input";
import { syncRent } from "@/lib/billing";
import { addDays, lastRentDate, nextRentDate, noticeCheck, today } from "@/lib/calc";
import { checkSecret, guestToken, hmacHex, inviteIdFrom, same, sha, sign } from "@/lib/crypto";
import { cook } from "@/lib/kitchen";
import { settle, startPayment, type Settled } from "@/lib/payments";
import { demoPay, gatewayFor } from "@/lib/gateway";

const token = (f: FormData) => String(f.get("token") ?? "");
const DEPT = { Food: "Kitchen", "Room cleaning": "Housekeeping", Maintenance: "Maintenance", Other: "Front desk" } as const;

/* Guest link */
export async function guestRequest(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)), cat = oneOf(f, "category", Object.keys(DEPT) as (keyof typeof DEPT)[], "what you need");
    await as({ guest: g.id }, async (q) => {
      const [n] = await q("select count(*)::int n from app.requests where guest_id=$1 and status in ('new','in progress')", [g.id]);
      if (n.n >= 10) throw new UserError("You have 10 open requests. Wait for some to be finished, or call the desk.");
      await q("insert into app.requests (id,business_id,property_id,room_id,guest_id,category,department,details) values ($1,$2,$3,$4,$5,$6,$7,$8)", [id(), g.business_id, g.property_id, g.room_id, g.id, cat, DEPT[cat], str(f, "details", "the details", 500, cat !== "Room cleaning")]);
    });
    revalidatePath("/g/[token]", "page"); return { ok: "Request sent." };
  });
}
export async function giveNotice(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)), d = date(f, "leaving_on", "your leaving date"), on = today();
    if (d < on || d > addDays(on, 365)) throw new UserError("Choose a date from today up to a year ahead.");
    const { shortBy } = noticeCheck(on, d, g.notice_days);
    if (shortBy && f.get("short_ok") !== "on") throw new UserError(`That is ${shortBy} day${shortBy > 1 ? "s" : ""} short of the notice period. Tick the box to send it anyway.`);
    await as({ guest: g.id }, (q) => q("insert into app.notices (id,business_id,property_id,guest_id,leaving_on,reason,short_by_days) values ($1,$2,$3,$4,$5,$6,$7)", [id(), g.business_id, g.property_id, g.id, d, str(f, "reason", "the reason", 300, false), shortBy]));
    revalidatePath("/g/[token]", "page"); return { ok: "Notice sent. The manager will confirm it." };
  });
}
export async function withdrawNotice(f: FormData) {
  return attempt(async () => { const g = await requireGuest(token(f)); await as({ guest: g.id }, (q) => q("update app.notices set status='withdrawn' where guest_id=$1 and status='pending'", [g.id])); revalidatePath("/g/[token]", "page"); return { ok: "Notice withdrawn." }; });
}
const SIGN: Record<string, string> = { changed: "The undertaking was updated while you were reading. Refresh the page, read it again and sign.", missing: "This link is not active. Ask the manager for help." };
export async function signUndertaking(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)); if (f.get("agree") !== "on") throw new UserError("Tick the box to accept the undertaking."); const sig = signature(f);
    const [r] = await as({ guest: g.id }, (q) => q("select app.guest_sign($1,$2) r", [uuid(f, "undertaking"), sig])); if (SIGN[r.r]) throw new UserError(SIGN[r.r]);
    revalidatePath("/g/[token]", "page"); return { ok: "Signed. You can read your copy under Rules at any time." };
  });
}
/** A guest fills in their own details. The bed and rent were fixed by the manager when the link was made. */
export async function joinPg(f: FormData) {
  let to = "";
  const r = await attempt(async () => {
    const iid = inviteIdFrom(token(f)); if (!iid) throw new UserError("This link is not right. Ask the manager for a new one.");
    if (f.get("agree") !== "on") throw new UserError("Tick the box to accept and continue.");
    const g = guestDetails(f), gid = id();
    await asSystem(async (q) => {
      const [i] = await q("select i.*, z.suspended from app.invites i join app.businesses z on z.id=i.business_id where i.id=$1 for update of i", [iid]), on = today();
      if (!i || i.cancelled_at || i.suspended || i.expires_on < on) throw new UserError("This link has expired. Ask the manager for a new one.");
      if (i.used_at) throw new UserError("This link has already been used. Ask the manager for your guest link.");
      await q("select 1 from app.properties where id=$1 for share", [i.property_id]); // nothing new can be published while this guest signs
      const [u] = await q("select id from app.undertakings where property_id=$1 order by version desc limit 1", [i.property_id]); if (u && u.id !== f.get("undertaking")) throw new UserError(SIGN.changed);
      const sig = u ? signature(f) : "", joined = i.joined_on ?? date(f, "joined_on", "your joining date"); checkJoined(joined, i.kind);
      const from = i.kind === "new" ? joined : i.kind === "staying now" ? (lastRentDate(joined, on) < joined ? joined : lastRentDate(joined, on)) : lastRentDate(joined, on) === on ? on : nextRentDate(joined, on);
      await q(`insert into app.guests (name,phone,secondary_name,secondary_relation,secondary_phone,home_address,id_type,id_last4,id,business_id,property_id,bed_id,rent_paise,deposit_paise,joined_on,billing_from,rules_accepted_on,must_sign)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`, [...g, gid, i.business_id, i.property_id, i.bed_id, i.rent_paise, i.deposit_paise, joined, from, on, u?.id ?? null]);
      if (u) { await q("select set_config('app.guest_id',$1,true)", [gid]); const [r] = await q("select app.guest_sign($1,$2) r", [u.id, sig]); if (r.r !== "ok") throw new UserError(SIGN[r.r] ?? "The undertaking could not be signed. Try again."); }
      if (i.deposit_paise) await q("insert into app.charges (id,business_id,property_id,guest_id,kind,label,amount_paise,due_on) values ($1,$2,$3,$4,'deposit','Security deposit',$5,$6)", [id(), i.business_id, i.property_id, gid, i.deposit_paise, joined > on ? joined : on]);
      await syncRent(q, [i.property_id], { guestId: gid }); await q("update app.invites set used_at=now(), guest_id=$2 where id=$1", [i.id, gid]);
    });
    to = `/g/${guestToken(gid, 1)}?joined=1`;
  });
  if (r.error) return r.error.startsWith("That bed was just taken") ? { error: "Someone is already in this bed. Ask the manager to check and send a new link." } : r;
  redirect(to);
}
export async function skipMeals(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)); let late = 0;
    await as({ guest: g.id }, async (q) => { for (const m of await q("select * from app.my_meals()")) { const want = f.get(`skip-${m.day}-${m.meal}`) === "on"; if (!f.has(`seen-${m.day}-${m.meal}`) || want === m.skipped) continue; const [r] = await q("select app.set_skip($1,$2,$3) r", [m.day, m.meal, want]); if (r.r !== "ok") late++; } });
    revalidatePath("/g/[token]", "page"); if (late) throw new UserError("Cooking has already started for one of those meals, so it was not changed. The rest is saved."); return { ok: "Saved. The kitchen will cook for the right number." };
  });
}
export async function sendVotes(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)), picks = [...f.entries()].filter(([k, v]) => k.startsWith("vote-") && /^[0-9a-f-]{36}$/.test(String(v))).slice(0, 21);
    if (!picks.length) throw new UserError("Choose at least one meal option first.");
    await as({ guest: g.id }, async (q) => { for (const [, v] of picks) { const [r] = await q("select app.cast_vote($1) r", [v]); if (r.r !== "ok") throw new UserError(r.r === "closed" ? "Voting has closed for this week." : "The menu has changed. Refresh the page and vote again."); } });
    revalidatePath("/g/[token]", "page"); return { ok: "Votes saved. You can change them until voting closes." };
  });
}
export async function beginPayment(f: FormData) {
  return attempt(async () => { const g = await requireGuest(token(f)); return { ok: "", data: { ...(await startPayment(g, money(f, "amount", "the amount"))), name: g.name, phone: g.phone, business: g.business } }; });
}
const SAY: Record<Settled, { ok?: string; error?: string }> = {
  paid: { ok: "Payment received. Thank you." }, "already paid": { ok: "Payment received. Thank you." },
  pending: { ok: "Your bank is still confirming this payment. Check back in a few minutes before paying again." },
  "not allowed": { error: "Credit cards are not accepted. You have not been charged. Any amount held will be released to your card." },
  failed: { error: "The payment did not go through. Try again, or use another method." }, unknown: { error: "This payment could not be matched. Do not pay again. Show the manager your payment ID." } };
export async function confirmPayment(f: FormData) {
  return attempt(async () => {
    const g = await requireGuest(token(f)), pay = str(f, "payment", "the payment", 60), order = str(f, "order", "the order", 60);
    const gw = await asSystem((q) => gatewayFor(q, g.business_id));
    if (!gw || !same(hmacHex(gw.secret, `${order}|${pay}`), String(f.get("signature") ?? ""))) return SAY.unknown;
    const r = await settle(g.business_id, pay, gw); revalidatePath("/g/[token]", "page"); return SAY[r];
  });
}
export async function demoPayment(f: FormData) {
  return attempt(async () => {
    if (!isDemo()) throw new UserError("Only available with sample data.");
    const g = await requireGuest(token(f)), order = str(f, "order", "the order", 60);
    const [p] = await asSystem((q) => q("select amount_paise from app.payments where razorpay_order_id=$1 and guest_id=$2", [order, g.id]));
    if (!p) return SAY.unknown;
    const r = await settle(g.business_id, demoPay(order, p.amount_paise, oneOf(f, "how", ["upi", "debit", "credit", "fail"] as const)));
    revalidatePath("/g/[token]", "page"); return SAY[r];
  });
}

/* Worker tablet */
export async function pairTablet(f: FormData) {
  const r = await attempt(async () => {
    const c = str(f, "code", "the code", 12).toUpperCase().replace(/\s/g, "");
    const [t] = await asSystem((q) => q("update app.tablets set paired_at=now(), code_hash=null where code_hash=$1 and code_expires_at>now() and not revoked returning id", [sha(c)]));
    if (!t) throw new UserError("That code is wrong or has expired. Make a new one in Setup.");
    (await cookies()).set("tablet", sign("tablet", { id: t.id }, 365), cookieOpts(365));
  });
  if (r.error) return r; redirect("/tablet");
}
export async function completeTask(f: FormData) {
  return attempt(async () => {
    const t = await currentTablet(); if (!t) throw new UserError("This tablet is disconnected. Ask the manager to connect it again.");
    const wid = uuid(f, "worker_id", "your name"), task = uuid(f, "task_id"), pin = String(f.get("pin") ?? "");
    // The PIN result is saved in its own step, so a wrong PIN still counts towards the lock.
    const w = await asSystem(async (q) => {
      const [w] = await q("select *, coalesce(locked_until>now(),false) locked from app.workers where id=$1 and property_id=$2 and active for update", [wid, t.property_id]);
      if (!w) return "Choose your name.";
      if (w.locked) return "Too many wrong PINs. Wait 5 minutes, or ask the manager for a new PIN.";
      if (!checkSecret(pin, w.pin_hash)) {
        await q("update app.workers set failed_pins=case when failed_pins>=4 then 0 else failed_pins+1 end, locked_until=case when failed_pins>=4 then now()+interval '5 minutes' end where id=$1", [w.id]);
        return "That PIN is not right. Try again.";
      }
      await q("update app.workers set failed_pins=0, locked_until=null where id=$1", [w.id]); return w;
    });
    if (typeof w === "string") throw new UserError(w);
    const done = await asSystem(async (q) => f.get("kind") === "meal"
      ? ((await q("select 1 from app.meal_dishes where id=$1 and property_id=$2", [task, t.property_id])).length && (await cook(q, task, { worker: w.id })) ? [1] : [])
      : f.get("kind") === "request"
      ? q("update app.requests set status='done', done_at=now(), done_by=$3 where id=$1 and property_id=$2 and status in ('new','in progress') returning id", [task, t.property_id, w.id])
      : q("insert into app.routine_done (task_id,business_id,property_id,done_on,worker_id) select id,business_id,property_id,$4,$3 from app.routine_tasks where id=$1 and property_id=$2 and active on conflict do nothing returning task_id", [task, t.property_id, w.id, today()]));
    revalidatePath("/tablet");
    if (!done.length) throw new UserError("This task was already finished.");
    return { ok: `Done. Thank you, ${w.name}.` };
  });
}

/* Anonymous feedback: reads nothing about the sender and passes nothing on. */
export async function sendFeedback(f: FormData) {
  return attempt(async () => {
    const kind = oneOf(f, "kind", ["complaint", "review"] as const, "complaint or review");
    const [r] = await as({}, (q) => q("select app.submit_feedback($1,$2,$3,$4,$5) r", [str(f, "code", "the code", 20), kind, kind === "review" ? int(f, "rating", "a rating", 1, 5) : null, oneOf(f, "topic", ["Food", "Cleanliness", "Staff", "Safety", "Facilities", "Other"], "a topic"), str(f, "message", "your message", 2000)]));
    if (r.r === "full") throw new UserError("This page has reached its limit for today. Please try again tomorrow.");
    if (r.r !== "ok") throw new UserError("This feedback page is no longer in use.");
    return { ok: "Sent. Nothing was saved about who you are." };
  });
}
