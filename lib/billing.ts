import { randomUUID } from "node:crypto";
import type { Q } from "./db";
import { addDays, cycleRent, rentCycles, shortDate, today } from "./calc";

/** Rent shows up this many days before it is due, so reminders can go out early. */
export const DAYS_AHEAD = 5;
/** Creates each period's rent from the guest's joining date, and adjusts the last one when a leaving date is set. Safe to run repeatedly. */
export async function syncRent(q: Q, propertyIds: string[], opts: { guestId?: string; endOn?: string } = {}) {
  if (!propertyIds.length) return;
  const on = today();
  const guests = await q(`select g.*, p.rent_grace_days from app.guests g join app.properties p on p.id=g.property_id
    where g.property_id = any($1::uuid[]) and g.left_on is null and ($2::uuid is null or g.id=$2)`, [propertyIds, opts.guestId ?? null]);
  if (!guests.length) return;
  const charges = await q(`select * from app.charges where kind='rent' and from_on is not null and guest_id = any($1::uuid[])`, [guests.map((g) => g.id)]);
  const have = new Map(charges.map((c) => [`${c.guest_id}/${c.from_on}`, c]));
  for (const g of guests) {
    // Someone who stays past their leaving date is still charged up to today.
    const end: string | null = opts.endOn ?? (g.expected_vacate_on ? (g.expected_vacate_on < on ? on : g.expected_vacate_on) : null);
    for (const c of rentCycles(g.joined_on, g.billing_from, addDays(on, DAYS_AHEAD))) {
      const old = have.get(`${g.id}/${c.from}`), amount = cycleRent(old?.base_rent_paise ?? g.rent_paise, c, end);
      if (old && !amount) await q("delete from app.charges where id=$1", [old.id]);
      else if (old) { if (old.amount_paise !== amount) await q("update app.charges set amount_paise=$2 where id=$1", [old.id, amount]); }
      else if (amount) await q(`insert into app.charges (id,business_id,property_id,guest_id,kind,period,label,amount_paise,base_rent_paise,due_on,from_on,to_on)
        values ($1,$2,$3,$4,'rent',$5,$6,$7,$8,$9,$5::text::date,$10) on conflict do nothing`,
        [randomUUID(), g.business_id, g.property_id, g.id, c.from, `Rent, ${shortDate(c.from)} to ${shortDate(c.to)}`, amount, g.rent_paise, addDays(c.from, g.rent_grace_days), c.to]);
    }
  }
}
