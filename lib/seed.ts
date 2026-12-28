import { randomUUID as id } from "node:crypto";
import type { Q } from "./db";
import { addDays, lastRentDate, today } from "./calc";
import { code, hashSecret } from "./crypto";
import { syncRent } from "./billing";
import { seedKitchen } from "./seed-kitchen";

export const DEMO_PASSWORD = "sample-pass-1", DEMO_PIN = "1234";
export const RULES = `Gate closes at 10:30 pm. Tell the manager in advance if you will be late.
Visitors may meet you in the common area only, until 8 pm.
Rent is due on the date shown on your payment page.
Give notice through your guest link before you vacate.
No smoking or alcohol inside the building.
Switch off lights, fans and geysers when you leave the room.
Keep the kitchen and washrooms clean after use.`;

export const DECLARATION = "I have read and understood this undertaking. I agree to follow it for as long as I stay here, and I sign it of my own free will.";
const SIGNATURE = "M90 150L120 70L140 150L160 95L185 150L210 110L235 140L260 105L285 140L310 90L330 150L370 100L400 145L440 110L500 130";

/** Made-up people and numbers, for trying the app. */
export async function seedIfEmpty(q: Q) {
  if ((await q("select 1 from app.staff limit 1")).length) return;
  await seed(q);
}
/** With an owner, adds one sample business that belongs to that login. Without one, adds everything the demo needs. */
export async function seed(q: Q, owned?: { business: string; staff: string }) {
  const on = today(), hash = hashSecret(DEMO_PASSWORD), pin = hashSecret(DEMO_PIN);
  const staff = async (b: string | null, email: string, name: string, role: string) => {
    const s = id(); await q("insert into app.staff (id,business_id,email,name,role) values ($1,$2,$3,$4,$5)", [s, b, email, name, role]);
    await q("insert into app.local_passwords values ($1,$2)", [s, hash]); return s;
  };
  if (!owned) await staff(null, "admin@example.com", "Platform admin", "admin");
  const names = ["Aarav Mehta","Diya Nair","Rohan Kulkarni","Sneha Reddy","Kabir Singh","Ananya Rao","Vikram Joshi","Meera Pillai","Farhan Khan","Ishita Das","Arjun Patil","Kavya Iyer","Nikhil Jain","Pooja Shetty","Sameer Ali","Tara Menon","Yash Gupta","Zoya Sheikh","Dev Malhotra","Ritu Bose","Harsh Vyas","Lavanya S","Manav Shah","Nisha Roy"];
  let n = 0;
  const place = async (b: string, name: string, address: string, floors: number[][], vacant: number[], due: number) => {
    const p = id();
    await q("insert into app.properties (id,business_id,name,address,notice_days,rent_grace_days,rules,rules_updated_on,feedback_code) values ($1,$2,$3,$4,30,$5,$6,$7,$8)", [p, b, name, address, due, RULES, addDays(on, -90), code(10)]);
    const W: string[] = [], who = [["Lakshmi","Housekeeping"],["Raju","Housekeeping"],["Suresh","Kitchen"],["Imran","Maintenance"],["Bahadur","Security"]];
    for (const [i, [w, d]] of who.entries()) { W.push(id()); await q("insert into app.workers (id,business_id,property_id,name,phone,department,pin_hash) values ($1,$2,$3,$4,$5,$6,$7)", [W[i], b, p, w, `+9100000005${String(n + i).padStart(2, "0")}`, d, pin]); }
    const guests: { g: string; room: string }[] = []; let k = 0;
    for (const [f, rooms] of floors.entries()) for (const [r, sharing] of rooms.entries()) {
      const room = id(); await q("insert into app.rooms (id,business_id,property_id,name,floor,sharing) values ($1,$2,$3,$4,$5,$6)", [room, b, p, String((f + 1) * 100 + r + 1), f + 1, sharing]);
      for (let i = 0; i < sharing; i++) {
        const bed = id(); await q("insert into app.beds (id,business_id,property_id,room_id,label) values ($1,$2,$3,$4,$5)", [bed, b, p, room, "ABCDEFGHIJKL"[i]]);
        if (vacant.includes(k++)) continue;
        const g = id(), nm = names[n % names.length], rent = [0, 14000, 9500, 7500, 6500][sharing] * 100;
        const joined = addDays(on, -120 - n * 5), from = lastRentDate(joined, addDays(lastRentDate(joined, on), -1));
        await q(`insert into app.guests (id,business_id,property_id,bed_id,name,phone,secondary_name,secondary_relation,secondary_phone,home_address,id_type,id_last4,rent_paise,deposit_paise,joined_on,billing_from,rules_accepted_on)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Sample address','Aadhaar',$10,$11,$12,$13,$14,$15)`,
          [g, b, p, bed, nm, `+9100000001${String(n).padStart(2, "0")}`, `${["Sunil", "Asha", "Prakash"][n % 3]} ${nm.split(" ")[1]}`, ["Father", "Mother", "Brother"][n % 3], `+9100000003${String(n).padStart(2, "0")}`, String(1000 + n * 37).slice(-4), rent, rent, joined, from, n % 5 ? addDays(on, -80) : null]);
        guests.push({ g, room }); n++;
      }
    }
    // Sample undertaking: most guests have signed, a few still have to.
    const u = id(); await q("insert into app.undertaking_drafts (property_id,business_id,rules,declaration,notice_days) values ($1,$2,$3,$4,30)", [p, b, RULES, DECLARATION]);
    await q("insert into app.undertakings (id,business_id,property_id,version,rules,declaration,notice_days,notice_text,for_everyone,published_at,published_by) values ($1,$2,$3,1,$4,$5,30,app.notice_line(30),true,now()-interval '90 days','Sample Owner')", [u, b, p, RULES, DECLARATION]);
    await q("update app.guests set must_sign=$2 where property_id=$1 and rules_accepted_on is null", [p, u]);
    await q(`insert into app.undertaking_signatures (business_id,property_id,guest_id,undertaking_id,signature,details,signed_at) select g.business_id,g.property_id,g.id,$2,$3,jsonb_build_object('name',g.name,'room',r.name,'bed',b.label,'pg',$4::text,'business',z.name,'rent',g.rent_paise,'deposit',g.deposit_paise,'joined',g.joined_on),now()-interval '80 days'
      from app.guests g join app.beds b on b.id=g.bed_id join app.rooms r on r.id=b.room_id join app.businesses z on z.id=g.business_id where g.property_id=$1 and g.must_sign is null`, [p, u, SIGNATURE, name]);
    await syncRent(q, [p]);
    return { p, W, guests };
  };
  const cash = async (b: string, p: string, g: string, by: string, how: (total: number, rent: number) => number) => {
    const c = await q("select amount_paise from app.charges where guest_id=$1 order by due_on", [g]);
    const amt = how(c.reduce((a, x) => a + x.amount_paise, 0), c[0].amount_paise);
    if (amt > 0) await q("insert into app.payments (id,business_id,property_id,guest_id,amount_paise,method,status,paid_on,recorded_by) values ($1,$2,$3,$4,$5,'cash','paid',$6,$7)", [id(), b, p, g, amt, addDays(on, -2), by]);
  };
  const b1 = owned?.business ?? id(); if (!owned) await q("insert into app.businesses (id,name,phone) values ($1,'Sunrise Stays','+910000000001')", [b1]);
  const owner = owned?.staff ?? (await staff(b1, "owner@example.com", "Sample Owner", "owner")), mgr = owned ? owner : await staff(b1, "manager@example.com", "Sample Manager", "manager");
  const a = await place(b1, "Sunrise Koramangala", "5th Block, Koramangala, Bengaluru", [[1, 2, 3], [2, 2, 3], [3, 4]], [4, 9, 17], 0);
  const c = await place(b1, "Sunrise HSR", "Sector 2, HSR Layout, Bengaluru", [[2, 2], [3, 1]], [2, 6], 3);
  if (!owned) await q("insert into app.staff_properties values ($1,$2,$3)", [mgr, a.p, b1]);
  for (const [i, x] of a.guests.entries()) await cash(b1, a.p, x.g, mgr, (t, r) => (i % 6 === 3 ? r : i % 6 === 5 ? t - 300000 : t));
  for (const [i, x] of c.guests.entries()) await cash(b1, c.p, x.g, owner, (t, r) => (i % 4 === 2 ? r : t));
  await q("update app.guests set expected_vacate_on=$2 where id=$1", [a.guests[1].g, addDays(on, 12)]);
  await q("insert into app.notices (id,business_id,property_id,guest_id,leaving_on,reason,status,decided_by) values ($1,$2,$3,$4,$5,'Moving closer to work','confirmed',$6)", [id(), b1, a.p, a.guests[1].g, addDays(on, 12), mgr]);
  await q("insert into app.notices (id,business_id,property_id,guest_id,leaving_on,reason,short_by_days) values ($1,$2,$3,$4,$5,'Course finished',9)", [id(), b1, a.p, a.guests[6].g, addDays(on, 21)]);
  const req = (x: { g: string; room: string }, cat: string, dep: string, d: string, st = "new", w: string | null = null) =>
    q("insert into app.requests (id,business_id,property_id,room_id,guest_id,category,department,details,status,worker_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id(), b1, a.p, x.room, x.g, cat, dep, d, st, w]);
  await req(a.guests[2], "Room cleaning", "Housekeeping", "Please clean before 5 pm"); await req(a.guests[4], "Maintenance", "Maintenance", "Fan makes a loud noise", "in progress", a.W[3]);
  await req(a.guests[7], "Food", "Kitchen", "Jain dinner today"); await req(a.guests[9], "Other", "Front desk", "Spare key needed");
  for (const [i, [t, d]] of [["Sweep and mop all corridors","Housekeeping"],["Clean common washrooms","Housekeeping"],["Serve breakfast by 8 am","Kitchen"],["Refill drinking water","Kitchen"],["Check water tank and motor","Maintenance"],["Lock main gate at 10:30 pm","Security"]].entries()) {
    const k = id(); await q("insert into app.routine_tasks (id,business_id,property_id,title,department) values ($1,$2,$3,$4,$5)", [k, b1, a.p, t, d]);
    if (i === 2) await q("insert into app.routine_done (task_id,business_id,property_id,done_on,worker_id) values ($1,$2,$3,$4,$5)", [k, b1, a.p, on, a.W[2]]);
  }
  await q("insert into app.feedback (business_id,property_id,kind,rating,topic,message,created_on) values ($1,$2,'complaint',null,'Cleanliness','The second floor washroom was not cleaned over the weekend.',$3),($1,$2,'review',4,'Food','Dinner has been better this month. More variety at breakfast would help.',$4)", [b1, a.p, addDays(on, -1), addDays(on, -4)]);
  await seedKitchen(q, b1, a.p, owner, a.guests.map((x) => x.g));
  for (const [i, m] of ["Breakfast", "Lunch", "Dinner"].entries()) for (const x of a.guests.slice(i, i * 2 + 2)) await q("insert into app.meal_skips values ($1,$2,$3,$4,$5)", [x.g, b1, a.p, addDays(on, 1), m]);
  if (owned) return;
  const b2 = id(); await q("insert into app.businesses (id,name) values ($1,'Lakeview PG')", [b2]);
  await staff(b2, "other-owner@example.com", "Another Owner", "owner");
  await place(b2, "Lakeview Main", "Powai, Mumbai", [[2, 3]], [1], 0);
}
