import { randomUUID as id } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { as, asSystem, liteDriver, migrate, pgDriver, setDriver } from "@/lib/db"; import { seedIfEmpty } from "@/lib/seed"; import { signature } from "@/lib/input";
process.env.APP_SECRET = "x".repeat(40);
let d: any, owner: any, mgr: any, other: any, p: any, gs: any[]; const SIG = "M10 10" + "L20 30L40 10".repeat(6);
const sys = (s: string, v: any[] = []) => asSystem((q) => q(s, v));
const draft = (rules: string, days: number) => as({ staff: owner.id }, (q) => q("insert into app.undertaking_drafts (property_id,business_id,rules,declaration,notice_days) values ($1,$2,$3,'I agree',$4) on conflict (property_id) do update set rules=excluded.rules, notice_days=excluded.notice_days, updated_at=clock_timestamp() returning updated_at::text seen", [p.id, p.business_id, rules, days])).then((r) => r[0].seen);
const publish = (who: any, all: boolean, seen: string) => as({ staff: who.id }, (q) => q("select app.publish_undertaking($1,$2,$3) r", [p.id, all, seen])).then((r) => r[0].r);
const sign = (g: any, u: string, s = SIG) => as({ guest: g.id }, (q) => q("select app.guest_sign($1,$2) r", [u, s])).then((r) => r[0].r);
const guest = (g: any) => sys("select * from app.guests where id=$1", [g.id]).then((r) => r[0]);
const latest = () => sys("select * from app.undertakings where property_id=$1 order by version desc limit 1", [p.id]).then((r) => r[0]);
beforeAll(async () => {
  d = process.env.TEST_DATABASE_URL ? await pgDriver(process.env.TEST_DATABASE_URL) : await liteDriver(); setDriver(d); await migrate(d); await d.tx(seedIfEmpty);
  const s = (e: string) => sys("select * from app.staff where email=$1", [e]).then((r) => r[0]); owner = await s("owner@example.com"); mgr = await s("manager@example.com"); other = await s("other-owner@example.com");
  [p] = await sys("select * from app.properties where name like '%Kora%'"); gs = await sys("select * from app.guests where property_id=$1 and left_on is null order by must_sign nulls first, name", [p.id]);
});
afterAll(() => d.close());

it("lets nobody change or delete a published version or a signature, even with full database access", async () => {
  const no = /cannot be changed/;
  await expect(as({ staff: owner.id }, (q) => q("update app.undertakings set rules='x'"))).rejects.toMatchObject({ code: "42501" }); await expect(as({ staff: owner.id }, (q) => q("delete from app.undertaking_signatures"))).rejects.toMatchObject({ code: "42501" });
  await expect(sys("update app.undertakings set rules='x'")).rejects.toThrow(no); await expect(sys("delete from app.undertakings")).rejects.toThrow(no); await expect(sys("delete from app.undertaking_signatures")).rejects.toThrow(no);
  await expect(sys("update app.undertaking_signatures set signature=$1", [SIG])).rejects.toThrow(no); await expect(sys("update app.undertaking_signatures set voided_at=now(), details='{}'")).rejects.toThrow(no);
});
it("lets only the owner edit the draft and publish", async () => {
  await expect(as({ staff: mgr.id }, (q) => q("insert into app.undertaking_drafts (property_id,business_id,rules,declaration,notice_days) values ($1,$2,'x','x',1)", [p.id, p.business_id]))).rejects.toMatchObject({ code: "42501" });
  const [{ seen }] = await sys("select updated_at::text seen from app.undertaking_drafts where property_id=$1", [p.id]);
  expect(await publish(mgr, true, seen)).toBe("denied"); expect(await publish(other, true, seen)).toBe("denied"); expect(await publish(owner, true, seen)).toBe("same"); expect(await publish(owner, true, "old")).toBe("stale");
  expect(await as({ staff: other.id }, (q) => q("select * from app.undertaking_signatures where property_id=$1", [p.id]))).toHaveLength(0); expect((await as({ staff: mgr.id }, (q) => q("select * from app.undertaking_signatures"))).length).toBeGreaterThan(5);
});
it("keeps signatures and notice periods when a new version is only for new guests", async () => {
  const before = await sys("select count(*)::int n from app.undertaking_signatures where voided_at is null"), seen = await draft("New rule", 45);
  expect(await publish(owner, false, seen)).toBe("2"); expect((await sys("select count(*)::int n from app.undertaking_signatures where voided_at is null"))[0].n).toBe(before[0].n);
  expect((await guest(gs[0])).must_sign).toBeNull(); expect((await guest(gs[0])).notice_days).toBe(30); expect((await sys("select notice_days from app.properties where id=$1", [p.id]))[0].notice_days).toBe(45);
  expect((await latest()).notice_text).toBe("NOTICE PERIOD: 45 DAYS. I MUST GIVE AT LEAST 45 DAYS' NOTICE BEFORE I VACATE.");
});
it("voids current signatures when a new version is for everyone, and takes new ones", async () => {
  const old = (await latest()).id, seen = await draft("Stricter rule", 60); expect(await publish(owner, true, seen)).toBe("3"); const u = await latest();
  const s = await sys("select * from app.undertaking_signatures where property_id=$1", [p.id]); expect(s.every((x) => x.voided_at && x.void_reason === "Replaced by version 3")).toBe(true);
  expect((await sys("select count(*)::int n from app.undertaking_signatures where property_id<>$1 and voided_at is not null", [p.id]))[0].n).toBe(0);
  expect((await guest(gs[0])).notice_days).toBe(30); expect(await sign(gs[0], old)).toBe("changed"); await expect(sign(gs[0], u.id, "<script>")).rejects.toMatchObject({ code: "23514" });
  expect(await sign(gs[0], u.id)).toBe("ok"); expect(await sign(gs[0], u.id)).toBe("done"); const g = await guest(gs[0]); expect([g.must_sign, g.notice_days]).toEqual([null, 60]);
  await sys("update app.guests set name='Changed Later' where id=$1", [g.id]); expect((await as({ guest: g.id }, (q) => q("select * from app.undertaking_signatures where voided_at is null")))[0].details.name).toBe(gs[0].name);
  expect((await as({ guest: gs[1].id }, (q) => q("select * from app.undertaking_signatures"))).every((x) => x.guest_id === gs[1].id)).toBe(true);
});
it("refuses empty, tiny or tampered signatures", () => { const f = (v: string) => { const x = new FormData(); x.set("signature", v); return () => signature(x); }; expect(f(SIG)()).toBe(SIG); for (const v of ["", "M10 10L12 12", "M10 10\"/><script>", "L".repeat(80)]) expect(f(v)).toThrow(); });
it("keeps vendors inside one business", async () => {
  await as({ staff: mgr.id }, (q) => q("insert into app.vendors (id,business_id,name,phone) values ($1,$2,'Fresh Veg','+910000000900')", [id(), owner.business_id]));
  expect(await as({ staff: other.id }, (q) => q("select * from app.vendors"))).toHaveLength(0); expect(await as({ guest: gs[0].id }, (q) => q("select * from app.vendors"))).toHaveLength(0); expect(await as({ staff: owner.id }, (q) => q("select * from app.vendors"))).toHaveLength(1);
  await expect(as({ staff: other.id }, (q) => q("insert into app.vendors (id,business_id,name,phone) values ($1,$2,'x','+910000000901')", [id(), owner.business_id]))).rejects.toMatchObject({ code: "42501" });
});
