// Runs the real Razorpay connection code against a stand-in for Razorpay's servers.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { asSystem, liteDriver, migrate, setDriver } from "@/lib/db";
import { seedIfEmpty } from "@/lib/seed"; import { guestAccount, startPayment } from "@/lib/payments"; import { hmacHex, seal } from "@/lib/crypto"; import { POST } from "@/app/api/razorpay/webhook/[business]/route";
process.env.APP_SECRET = "x".repeat(40);
let d: any, g: any, pay: any; const calls: { url: string; body: any; auth: string }[] = [];
beforeAll(async () => {
  d = await liteDriver(); setDriver(d); await migrate(d); await d.tx(seedIfEmpty);
  for (const x of await asSystem((q) => q("select * from app.guests"))) if ((await asSystem((q) => guestAccount(q, x.id))).balance > 0) { g = x; break; }
  await asSystem((q) => q("insert into app.payment_accounts values ($1,'rzp_test_abc',$2,$3)", [g.business_id, seal("key-secret"), seal("hook-secret")]));
  vi.stubGlobal("fetch", async (url: string, o: any) => { const body = o.body && JSON.parse(o.body); calls.push({ url, body, auth: o.headers.authorization });
    if (url.endsWith("/orders")) return Response.json({ id: "order_1" }); if (url.endsWith("/capture")) { pay.status = "captured"; return Response.json(pay); } return Response.json(pay); });
});
afterAll(async () => { vi.unstubAllGlobals(); await d.close(); });
const hook = (secret: string) => { const body = JSON.stringify({ event: "payment.authorized", payload: { payment: { entity: { id: "pay_1" } } } }); return POST(new Request("http://x", { method: "POST", body, headers: { "x-razorpay-signature": hmacHex(secret, body) } }), { params: Promise.resolve({ business: g.business_id }) }); };
it("holds, checks and then collects money", async () => {
  const before = (await asSystem((q) => guestAccount(q, g.id))).balance; expect(await startPayment(g, 10000)).toMatchObject({ order: "order_1", keyId: "rzp_test_abc", demo: false });
  expect(calls[0]).toMatchObject({ url: "https://api.razorpay.com/v1/orders", body: { amount: 10000, currency: "INR", payment: { capture: "manual" } }, auth: "Basic " + Buffer.from("rzp_test_abc:key-secret").toString("base64") });
  pay = { id: "pay_1", order_id: "order_1", amount: 10000, currency: "INR", status: "authorized", method: "card", card: { type: "credit" } };
  expect((await hook("wrong")).status).toBe(401); expect(await (await hook("hook-secret")).json()).toEqual({ result: "not allowed" }); expect(calls.some((c) => c.url.endsWith("/capture"))).toBe(false);
  pay.card.type = "debit"; expect(await (await hook("hook-secret")).json()).toEqual({ result: "paid" }); expect(await (await hook("hook-secret")).json()).toEqual({ result: "already paid" });
  expect((await asSystem((q) => guestAccount(q, g.id))).balance).toBe(before - 10000); expect(calls.filter((c) => c.url.endsWith("/capture"))).toHaveLength(1);
});
