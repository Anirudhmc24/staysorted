import { account, today } from "./calc"; import type { Q } from "./db"; import { syncRent } from "./billing"; import { guestLink } from "./site";
/** Every guest in these PGs with what they owe. */
export async function dues(q: Q, ids: string[]) {
  await syncRent(q, ids); const on = today();
  const guests = await q("select g.*, p.name property, r.name room, r.id room_id, b.label bed from app.guests g join app.properties p on p.id=g.property_id join app.beds b on b.id=g.bed_id join app.rooms r on r.id=b.room_id where g.property_id=any($1::uuid[]) order by p.name, r.floor, length(r.name), r.name, b.label", [ids]);
  const charges = await q("select guest_id, amount_paise, due_on from app.charges where property_id=any($1::uuid[])", [ids]), pays = await q("select guest_id, amount_paise, paid_on, method from app.payments where property_id=any($1::uuid[]) and status='paid' and voided_at is null", [ids]);
  const by = <T extends { guest_id: string }>(l: T[]) => { const m = new Map<string, T[]>(); for (const x of l) m.set(x.guest_id, [...(m.get(x.guest_id) ?? []), x]); return m; }, C = by(charges), P = by(pays);
  return { pays, all: await Promise.all(guests.map(async (g) => ({ g, link: await guestLink(g), a: account((C.get(g.id) ?? []) as any, (P.get(g.id) ?? []).reduce((n, p) => n + p.amount_paise, 0), on) }))) };
}
