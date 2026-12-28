import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { as, asSystem, isDemo } from "./db";
import { checkSecret, guestIdFrom, guestToken, hashSecret, same, sign, unsign } from "./crypto";
import { supabaseKey, supabaseUrl } from "./env";
import { UserError } from "./input";
import { randomUUID } from "node:crypto";

export type Staff = { id: string; business_id: string; email: string; name: string; role: "admin" | "owner" | "manager"; session_version: number; business: string; logo: string | null; suspended: boolean };
const local = () => isDemo() || process.env.NODE_ENV === "test";
export const cookieOpts = (days: number) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" && !isDemo(), path: "/", maxAge: days * 86400 });

async function supabase(path: string, method: string, body: object) {
  const url = supabaseUrl(), key = supabaseKey();
  if (!url || !key) throw new Error("Supabase is not connected. See README.md.");
  const r = await fetch(`${url}/auth/v1${path}`, { method, cache: "no-store", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}
export const checkPassword = (p: string) => { if (p.length < 10 || p.length > 72) throw new UserError("Use a password of 10 to 72 characters."); return p; };

/** Creates the login itself. Returns the id to store in staff.auth_id. */
export async function createLogin(email: string, password: string): Promise<string | null> {
  checkPassword(password);
  if (local()) return null;
  const r = await supabase("/admin/users", "POST", { email, password, email_confirm: true });
  if (!r.ok) throw new UserError(r.status === 422 ? "That email already has a login, or the password is too weak." : "The login could not be created. Try again.");
  return r.json.id;
}
export async function removeLogin(authId: string | null) { if (authId && !local()) await supabase(`/admin/users/${authId}`, "DELETE", {}); }
export async function setPassword(staffId: string, password: string) {
  checkPassword(password);
  const [s] = await asSystem((q) => q("select auth_id from app.staff where id=$1", [staffId]));
  if (!local()) { const r = await supabase(`/admin/users/${s.auth_id}`, "PUT", { password }); if (!r.ok) throw new UserError("The password could not be changed. Try a stronger one."); }
  await asSystem(async (q) => {
    if (local()) await q("insert into app.local_passwords values ($1,$2) on conflict (staff_id) do update set hash=excluded.hash", [staffId, hashSecret(password)]);
    await q("update app.staff set session_version=session_version+1 where id=$1", [staffId]);
  });
}
export async function verifyPassword(email: string, password: string) {
  const [s] = await asSystem((q) => q(`select s.*, l.hash from app.staff s left join app.local_passwords l on l.staff_id=s.id where lower(s.email)=lower($1) and s.active`, [email]));
  if (local()) return s?.hash && checkSecret(password, s.hash) ? s : null;
  const r = await supabase("/token?grant_type=password", "POST", { email, password });
  if (r.status === 429) throw new UserError("Too many tries. Wait a few minutes, then try again.");
  if (!r.ok || !r.json.user?.id) return null;
  if (s) return r.json.user.id === s.auth_id ? s : null;
  // First sign-in on a new site: only someone who can add users in the Supabase dashboard gets this far. They become the platform admin.
  return asSystem(async (q) => {
    await q("select pg_advisory_xact_lock(7203)"); if ((await q("select 1 from app.staff limit 1")).length) return null;
    const [a] = await q("insert into app.staff (id,auth_id,email,name,role) values ($1,$2,$3,'Platform admin','admin') returning *", [randomUUID(), r.json.user.id, email.toLowerCase()]); return a;
  });
}
export async function startSession(s: { id: string; session_version: number }) {
  (await cookies()).set("staff", sign("staff", { id: s.id, v: s.session_version }, 14), cookieOpts(14));
}
export const currentStaff = cache(async (): Promise<Staff | null> => {
  const t = unsign<{ id: string; v: number }>("staff", (await cookies()).get("staff")?.value);
  if (!t) return null;
  const [s] = await asSystem((q) => q(`select s.id,s.business_id,s.email,s.name,s.role,s.session_version,b.name business,b.logo,coalesce(b.suspended,false) suspended
    from app.staff s left join app.businesses b on b.id=s.business_id where s.id=$1 and s.active`, [t.id]));
  return s && s.session_version === t.v ? s : null;
});
export async function requireStaff(...roles: Staff["role"][]): Promise<Staff> {
  const s = await currentStaff();
  if (!s) redirect("/login");
  if (s.suspended) redirect("/suspended");
  if (!(roles.length ? roles : ["owner", "manager"]).includes(s.role)) redirect(s.role === "admin" ? "/admin" : "/today");
  return s;
}
/** The PGs this person may open, and the one they are looking at (null means all). */
export const scope = cache(async () => {
  const me = await requireStaff();
  const props = await as({ staff: me.id }, (q) => q("select * from app.properties order by name"));
  const c = (await cookies()).get("pg")?.value;
  const current = props.find((p) => p.id === c) ?? (props.length === 1 ? props[0] : null);
  return { me, props, current, ids: (current ? [current] : props).map((p) => p.id as string) };
});
export async function guestFromToken(token: string) {
  const id = guestIdFrom(token);
  if (!id) return null;
  const [g] = await as({ guest: id }, (q) => q(`select g.*, p.name property, coalesce(g.notice_days, p.notice_days) notice_days, r.name room, r.id room_id, b.label bed, z.name business, z.logo
    from app.guests g join app.properties p on p.id=g.property_id join app.beds b on b.id=g.bed_id join app.rooms r on r.id=b.room_id join app.businesses z on z.id=g.business_id where g.id=$1`, [id]));
  return g && same(token, guestToken(g.id, g.link_version)) ? g : null;
}
export async function requireGuest(token: string) { return (await guestFromToken(token)) ?? notFound(); }
export async function currentTablet() {
  const t = unsign<{ id: string }>("tablet", (await cookies()).get("tablet")?.value);
  if (!t) return null;
  const [r] = await asSystem((q) => q(`select t.*, p.name property from app.tablets t join app.properties p on p.id=t.property_id join app.businesses z on z.id=t.business_id
    where t.id=$1 and not t.revoked and t.paired_at is not null and not z.suspended`, [t.id]));
  return r ?? null;
}
