import { randomUUID as id } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, asSystem, liteDriver, migrate, pgDriver, setDriver } from "@/lib/db";
import { seedIfEmpty } from "@/lib/seed";
import { syncRent } from "@/lib/billing";
import { demoGateway, demoPay } from "@/lib/gateway";
import { guestAccount, settle, startPayment } from "@/lib/payments";
import { addDays, lastRentDate, today } from "@/lib/calc";
process.env.APP_SECRET = "x".repeat(40);
// Set TEST_DATABASE_URL to run the same checks on a real, empty Postgres database.
let d: any, owner: any, mgr: any, other: any, admin: any, pA: any, pB: any, pX: any, guests: any[];
beforeAll(async () => {
  d = process.env.TEST_DATABASE_URL ? await pgDriver(process.env.TEST_DATABASE_URL) : await liteDriver(); setDriver(d); await migrate(d); await d.tx(seedIfEmpty);
  const s = (e: string) => asSystem((q) => q("select * from app.staff where email=$1", [e])).then((r) => r[0]);
  owner = await s("owner@example.com"); mgr = await s("manager@example.com"); other = await s("other-owner@example.com"); admin = await s("admin@example.com");
  const ps = await asSystem((q) => q("select * from app.properties")); pA = ps.find((p) => p.name.includes("Kora")); pB = ps.find((p) => p.name.includes("HSR")); pX = ps.find((p) => p.name.includes("Lake"));
  guests = await asSystem((q) => q("select * from app.guests where property_id=$1 order by name", [pA.id]));
});
afterAll(() => d.close());
const TABLES = ["properties", "rooms", "beds", "guests", "charges", "payments", "workers", "requests", "routine_tasks", "notices", "feedback", "tablets"];
const denied = (p: Promise<any>) => expect(p).rejects.toMatchObject({ code: "42501" });
const debt = async (min = 100000) => { for (const g of guests) { const a = await asSystem((q) => guestAccount(q, g.id)); if (a.balance >= min) return { g, a }; } throw new Error("no debt"); };

describe("data separation", () => {
  it("shows each business only its own rows", async () => {
    for (const t of TABLES) {
      const mine = await as({ staff: owner.id }, (q) => q(`select business_id from app.${t}`)), theirs = await as({ staff: other.id }, (q) => q(`select business_id from app.${t}`));
      expect(mine.every((r) => r.business_id === owner.business_id), t).toBe(true); expect(theirs.every((r) => r.business_id === other.business_id), t).toBe(true);
    }
    expect((await as({ staff: owner.id }, (q) => q("select * from app.guests"))).length).toBeGreaterThan(5);
  });
  it("blocks changes to another business", async () => {
    expect(await as({ staff: other.id }, (q) => q("update app.guests set name='x' where id=$1 returning id", [guests[0].id]))).toHaveLength(0);
    await denied(as({ staff: other.id }, (q) => q("insert into app.rooms (id,business_id,property_id,name,sharing) values ($1,$2,$3,'x',1)", [id(), owner.business_id, pA.id])));
    await expect(as({ staff: other.id }, (q) => q("insert into app.rooms (id,business_id,property_id,name,sharing) values ($1,$2,$3,'x',1)", [id(), other.business_id, pA.id]))).rejects.toMatchObject({ code: "23503" });
  });
  it("limits managers to assigned PGs and away from payment keys and staff changes", async () => {
    expect((await as({ staff: mgr.id }, (q) => q("select id from app.properties"))).map((p) => p.id)).toEqual([pA.id]);
    expect(await as({ staff: mgr.id }, (q) => q("select id from app.guests where property_id=$1", [pB.id]))).toHaveLength(0);
    await asSystem((q) => q("insert into app.payment_accounts values ($1,'rzp_test_x','a','b')", [owner.business_id]));
    expect(await as({ staff: mgr.id }, (q) => q("select * from app.payment_accounts"))).toHaveLength(0); expect(await as({ staff: owner.id }, (q) => q("select * from app.payment_accounts"))).toHaveLength(1);
    await asSystem((q) => q("delete from app.payment_accounts"));
    await denied(as({ staff: mgr.id }, (q) => q("insert into app.staff_properties values ($1,$2,$3)", [mgr.id, pB.id, owner.business_id])));
    expect(await as({ staff: mgr.id }, (q) => q("update app.staff set role='owner' where id=$1 returning id", [mgr.id]))).toHaveLength(0);
    await denied(as({ staff: owner.id }, (q) => q("select * from app.local_passwords")));
  });
  it("keeps guest details from the platform admin, and everything from strangers", async () => {
    expect(await as({ staff: admin.id }, (q) => q("select * from app.guests"))).toHaveLength(0); expect(await as({ staff: admin.id }, (q) => q("select * from app.businesses"))).toHaveLength(2);
    for (const t of TABLES) expect(await as({}, (q) => q(`select * from app.${t}`)), t).toHaveLength(0);
  });
  it("cuts off a suspended business", async () => {
    await as({ staff: admin.id }, (q) => q("update app.businesses set suspended=true where id=$1", [other.business_id]));
    expect(await as({ staff: other.id }, (q) => q("select * from app.guests"))).toHaveLength(0);
    await as({ staff: admin.id }, (q) => q("update app.businesses set suspended=false where id=$1", [other.business_id]));
  });
  it("shows a guest only their own records", async () => {
    const me = { guest: guests[0].id };
    expect((await as(me, (q) => q("select id from app.guests"))).map((g) => g.id)).toEqual([guests[0].id]);
    expect((await as(me, (q) => q("select guest_id from app.charges"))).every((c) => c.guest_id === guests[0].id)).toBe(true);
    for (const t of ["workers", "feedback", "staff"]) expect(await as(me, (q) => q(`select * from app.${t}`)), t).toHaveLength(0);
    expect(await as(me, (q) => q("update app.guests set rent_paise=1 returning id"))).toHaveLength(0);
    await denied(as(me, (q) => q("insert into app.payments (id,business_id,property_id,guest_id,amount_paise,method,status,paid_on) values ($1,$2,$3,$4,100,'upi','paid',$5)", [id(), guests[0].business_id, pA.id, guests[0].id, today()])));
  });
  it("shows the tablet no guests or money", async () => {
    const t = id(); await asSystem((q) => q("insert into app.tablets (id,business_id,property_id,name,paired_at) values ($1,$2,$3,'T',now())", [t, owner.business_id, pA.id]));
    for (const x of ["guests", "payments", "charges", "feedback", "notices"]) expect(await as({ tablet: t }, (q) => q(`select * from app.${x}`)), x).toHaveLength(0);
    expect((await as({ tablet: t }, (q) => q("select * from app.requests"))).length).toBeGreaterThan(0);
  });
});
describe("stays and rent", () => {
  it("refuses two guests in one bed", async () => { const g = guests[0]; await expect(asSystem((q) => q("insert into app.guests (id,business_id,property_id,bed_id,name,phone,secondary_name,secondary_phone,rent_paise,joined_on,billing_from) values ($1,$2,$3,$4,'a','b','c','d',1,$5,$5)", [id(), g.business_id, g.property_id, g.bed_id, today()]))).rejects.toMatchObject({ code: "23505" }); });
  it("does not double rent when billing runs twice", async () => { const n = () => asSystem((q) => q("select count(*)::int n from app.charges")).then((r) => r[0].n); const a = await n(); await asSystem((q) => syncRent(q, [pA.id, pB.id])); await asSystem((q) => syncRent(q, [pA.id, pB.id])); expect(await n()).toBe(a); });
  it("lowers the last period, and restores it if the leaving date is removed", async () => {
    const g = guests.find((x) => !x.expected_vacate_on)!, now = lastRentDate(g.joined_on, today()), amt = () => asSystem((q) => q("select amount_paise a from app.charges where guest_id=$1 and from_on=$2", [g.id, now])).then((r) => r[0]?.a), full = await amt(); expect(full).toBe(g.rent_paise);
    await asSystem((q) => syncRent(q, [pA.id], { guestId: g.id, endOn: now })); expect(await amt()).toBeLessThan(full); await asSystem((q) => syncRent(q, [pA.id], { guestId: g.id })); expect(await amt()).toBe(full);
  });
  it("lists rent on the joining day, up to five days early", async () => {
    for (const c of await asSystem((q) => q("select c.*, g.joined_on, p.rent_grace_days gr from app.charges c join app.guests g on g.id=c.guest_id join app.properties p on p.id=c.property_id where kind='rent'"))) { expect(c.from_on).toBe(lastRentDate(c.joined_on, c.from_on)); expect(c.due_on).toBe(addDays(c.from_on, c.gr)); expect(c.from_on <= addDays(today(), 5)).toBe(true); }
  });
});
describe("join links", () => {
  it("belong to one business and one open link for each bed", async () => {
    const [b] = await asSystem((q) => q("select * from app.beds b where property_id=$1 and not exists (select 1 from app.guests g where g.bed_id=b.id and g.left_on is null)", [pA.id])), add = (staff: string) => as({ staff }, (q) => q("insert into app.invites (id,business_id,property_id,bed_id,rent_paise,kind,expires_on) values ($1,$2,$3,$4,100000,'new',$5)", [id(), b.business_id, b.property_id, b.id, today()]));
    await denied(add(other.id)); await add(mgr.id); await expect(add(mgr.id)).rejects.toMatchObject({ code: "23505" }); expect(await as({ staff: other.id }, (q) => q("select * from app.invites"))).toHaveLength(0); await denied(as({ staff: mgr.id }, (q) => q("update app.invites set used_at=now()")));
  });
});
describe("payments", () => {
  it("lets staff record cash only as themselves, and only void it", async () => {
    const { g } = await debt(), add = (by: string, m = "cash") => as({ staff: mgr.id }, (q) => q("insert into app.payments (id,business_id,property_id,guest_id,amount_paise,method,status,paid_on,recorded_by) values ($1,$2,$3,$4,100,$5,'paid',$6,$7)", [id(), g.business_id, g.property_id, g.id, m, today(), by]));
    await add(mgr.id); await denied(add(owner.id)); await expect(add(mgr.id, "upi")).rejects.toBeTruthy(); await denied(as({ staff: mgr.id }, (q) => q("update app.payments set amount_paise=1")));
  });
  it("settles UPI and debit once, including repeated confirmations and part payments", async () => {
    const { g, a } = await debt(200000), o = await startPayment(g, 100000), p = demoPay(o.order, 100000, "upi");
    const r = await Promise.all([settle(g.business_id, p, demoGateway), settle(g.business_id, p, demoGateway)]); expect(r.sort()).toEqual(["already paid", "paid"]); expect(await settle(g.business_id, p, demoGateway)).toBe("already paid");
    const b = await asSystem((q) => guestAccount(q, g.id)); expect(b.balance).toBe(a.balance - 100000);
    const o2 = await startPayment(g, 50000); expect(await settle(g.business_id, demoPay(o2.order, 50000, "debit"), demoGateway)).toBe("paid");
  });
  it("refuses credit cards, failures, wrong amounts and another business's payment", async () => {
    const { g, a } = await debt(), o = await startPayment(g, 5000), credit = demoPay(o.order, 5000, "credit");
    expect(await settle(g.business_id, credit, demoGateway)).toBe("not allowed"); expect((await demoGateway.fetchPayment(credit)).status).toBe("authorized");
    expect(await settle(g.business_id, demoPay(o.order, 5000, "fail"), demoGateway)).toBe("failed"); expect(await settle(g.business_id, demoPay(o.order, 100, "upi"), demoGateway)).toBe("unknown");
    expect(await settle(other.business_id, demoPay(o.order, 5000, "upi"), demoGateway)).toBe("unknown"); expect((await asSystem((q) => guestAccount(q, g.id))).balance).toBe(a.balance);
    await expect(startPayment(g, a.balance + 100)).rejects.toThrow("more than you owe");
    expect(await settle(g.business_id, demoPay(o.order, 5000, "upi"), demoGateway)).toBe("paid"); // retry on the same order
  });
});
describe("feedback", () => {
  it("stores nothing that identifies the sender", async () => {
    const send = () => as({}, (q) => q("select app.submit_feedback($1,'complaint',null,'Food','Test message') r", [pA.feedback_code])).then((r) => r[0].r); expect(await send()).toBe("ok");
    const [row] = await asSystem((q) => q("select * from app.feedback where message='Test message'")); expect(Object.keys(row).sort()).toEqual(["business_id", "created_on", "id", "kind", "message", "property_id", "rating", "status", "topic"]); expect(row.created_on).toBe(today());
    for (let i = 0; i < 40; i++) await send(); expect(await send()).toBe("full");
  });
});
describe("guest links", () => {
  it("stop when switched off or after checkout", async () => {
    const g = guests[3], see = () => as({ guest: g.id }, (q) => q("select id from app.guests"));
    expect(await see()).toHaveLength(1); await asSystem((q) => q("update app.guests set link_active=false where id=$1", [g.id])); expect(await see()).toHaveLength(0);
    await asSystem((q) => q("update app.guests set link_active=true, left_on=$2 where id=$1", [g.id, addDays(today(), 0)])); expect(await see()).toHaveLength(0);
    await asSystem((q) => q("update app.guests set left_on=null where id=$1", [g.id]));
  });
});
