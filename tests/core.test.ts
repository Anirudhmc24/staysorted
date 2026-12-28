import { describe, expect, it } from "vitest";
import { account, addDays, cycleRent, daysBetween, lastRentDate, nextRentDate, noticeCheck, rentCycles, today, worst } from "@/lib/calc";
import { guestIdFrom, guestToken, seal, sign, unseal, unsign } from "@/lib/crypto";
import { phone } from "@/lib/input";
process.env.APP_SECRET = "x".repeat(40);
describe("calculations", () => {
  it("uses the Indian date", () => { expect(today(new Date("2026-12-31T19:00:00Z"))).toBe("2027-01-01"); expect(today(new Date("2026-12-31T18:00:00Z"))).toBe("2026-12-31"); });
  it("handles month ends", () => { expect(addDays("2028-02-28", 1)).toBe("2028-02-29"); expect(daysBetween("2026-12-28", "2027-01-27")).toBe(30); });
  it("runs rent from the joining date, including short months", () => {
    expect(rentCycles("2026-12-10", "2026-12-10", "2027-01-15").map((c) => [c.from, c.to])).toEqual([["2026-12-10", "2027-01-09"], ["2027-01-10", "2027-02-09"]]);
    expect(rentCycles("2026-12-31", "2026-12-31", "2027-04-01").map((c) => c.from)).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(nextRentDate("2025-03-10", "2026-12-10")).toBe("2027-01-10"); expect(lastRentDate("2025-03-10", "2026-12-10")).toBe("2026-12-10"); expect(lastRentDate("2025-03-10", "2027-01-05")).toBe("2026-12-10"); expect(lastRentDate("2024-02-29", "2027-03-01")).toBe("2027-02-28");
  });
  it("charges part periods by the day", () => {
    const [c] = rentCycles("2026-12-10", "2026-12-10", "2026-12-10"); expect(c.days).toBe(31); expect(cycleRent(930000, c, null)).toBe(930000); expect(cycleRent(930000, c, "2026-12-19")).toBe(300000); expect(cycleRent(930000, c, "2026-12-01")).toBe(0);
    const [p] = rentCycles("2025-01-10", "2027-01-01", "2027-01-01"); expect([p.to, p.days]).toEqual(["2027-01-09", 31]); expect(cycleRent(930000, p, null)).toBe(270000);
  });
  it("works out status, oldest dues first", () => {
    const c = [{ amount_paise: 100, due_on: "2026-12-05" }, { amount_paise: 100, due_on: "2026-11-05" }];
    expect(account(c, 200, "2026-12-10").status).toBe("paid"); expect(account(c, 100, "2026-12-01").status).toBe("due"); expect(account(c, 150, "2026-12-05").status).toBe("part paid");
    expect(account(c, 50, "2026-12-10")).toMatchObject({ status: "overdue", overdue: 150, since: "2026-11-05" }); expect(account(c, 250, "2026-12-10").advance).toBe(50); expect(worst(["paid", "overdue", "due"])).toBe("overdue");
  });
  it("checks notice", () => { expect(noticeCheck("2026-12-28", "2027-01-27", 30).shortBy).toBe(0); expect(noticeCheck("2026-12-28", "2027-01-20", 30).shortBy).toBe(7); });
});
describe("links and secrets", () => {
  const g = "11111111-2222-4333-8444-555555555555";
  it("ties a guest link to its version", () => { const t = guestToken(g, 1); expect(guestIdFrom(t)).toBe(g); expect(guestToken(g, 2)).not.toBe(t); expect(guestIdFrom("nonsense")).toBeNull(); });
  it("rejects edited or misused tokens", () => { const t = sign("staff", { id: 1 }, 1); expect(unsign("staff", t)).toMatchObject({ id: 1 }); expect(unsign("tablet", t)).toBeNull(); expect(unsign("staff", "x" + t)).toBeNull(); expect(unsign("staff", sign("staff", {}, -1))).toBeNull(); });
  it("encrypts payment keys", () => { const s = seal("secret"); expect(s).not.toContain("secret"); expect(unseal(s)).toBe("secret"); });
  it("accepts Indian mobile formats", () => { const p = (v: string) => { const f = new FormData(); f.set("p", v); return phone(f, "p", "x"); }; expect(p("090000 00123")).toBe("+919000000123"); expect(p("+91 90000 00123")).toBe("+919000000123"); expect(p("9190000012")).toBe("+919190000012"); expect(() => p("12345")).toThrow(); });
});
