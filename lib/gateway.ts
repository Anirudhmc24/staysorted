import { randomUUID } from "node:crypto";
import { isDemo, type Q } from "./db";
import { unseal } from "./crypto";

export type RzpPayment = { id: string; order_id: string; amount: number; currency: string; status: string; method: string;
  card?: { type?: string }; upi?: { payer_account_type?: string } };
export interface Gateway { keyId: string; demo: boolean; secret: string;
  createOrder(amount: number, receipt: string): Promise<string>;
  fetchPayment(id: string): Promise<RzpPayment>; capture(id: string, amount: number): Promise<RzpPayment> }

function razorpay(keyId: string, secret: string): Gateway {
  const call = async (path: string, body?: object) => {
    const r = await fetch(`https://api.razorpay.com/v1${path}`, { method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(20000),
      headers: { authorization: "Basic " + Buffer.from(`${keyId}:${secret}`).toString("base64"), "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Razorpay ${r.status}: ${j?.error?.description ?? "request failed"}`);
    return j;
  };
  return { keyId, secret, demo: false,
    // Manual capture: money is collected only after settle() has checked that it is UPI or a debit card.
    createOrder: async (amount, receipt) => (await call("/orders", { amount, currency: "INR", receipt: receipt.slice(0, 40),
      payment: { capture: "manual", capture_options: { manual_expiry_period: 7200, refund_speed: "normal" } } })).id,
    fetchPayment: (id) => call(`/payments/${encodeURIComponent(id)}?expand[]=card`),
    capture: (id, amount) => call(`/payments/${encodeURIComponent(id)}/capture`, { amount, currency: "INR" }) };
}

const store = ((globalThis as any).__demoPays ??= new Map()) as Map<string, RzpPayment>;
export const demoGateway: Gateway = { keyId: "demo", secret: "demo", demo: true,
  createOrder: async () => "order_demo_" + randomUUID().slice(0, 12),
  fetchPayment: async (id) => { const p = store.get(id); if (!p) throw new Error("Unknown demo payment"); return p; },
  capture: async (id) => { const p = store.get(id)!; p.status = "captured"; return p; } };
export function demoPay(order_id: string, amount: number, how: "upi" | "debit" | "credit" | "fail") {
  const id = "pay_demo_" + randomUUID().slice(0, 12);
  store.set(id, { id, order_id, amount, currency: "INR", status: how === "fail" ? "failed" : "authorized", method: how === "upi" ? "upi" : "card", card: how === "upi" ? undefined : { type: how === "credit" ? "credit" : "debit" } });
  return id;
}
export async function gatewayFor(q: Q, businessId: string): Promise<Gateway | null> {
  const [a] = await q("select * from app.payment_accounts where business_id=$1", [businessId]);
  if (a) return razorpay(a.key_id, unseal(a.key_secret_enc));
  return isDemo() || process.env.NODE_ENV === "test" ? demoGateway : null;
}
