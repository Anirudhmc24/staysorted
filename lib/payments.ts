import { randomUUID } from "node:crypto";
import { asSystem, type Q } from "./db";
import { account, today } from "./calc";
import { syncRent } from "./billing";
import { gatewayFor, type Gateway } from "./gateway";
import { UserError } from "./input";

export async function guestAccount(q: Q, guestId: string) {
  const charges = await q("select * from app.charges where guest_id=$1 order by due_on, label", [guestId]);
  const payments = await q(`select p.*, s.name recorded_name from app.payments p left join app.staff s on s.id=p.recorded_by
    where guest_id=$1 and status<>'created' order by created_at desc`, [guestId]);
  const paid = payments.filter((p) => p.status === "paid" && !p.voided_at).reduce((n, p) => n + p.amount_paise, 0);
  return { charges, payments, ...account(charges as any, paid, today()) };
}

export async function startPayment(guest: { id: string; business_id: string; property_id: string }, amount: number) {
  const { gw, balance } = await asSystem(async (q) => {
    await syncRent(q, [guest.property_id], { guestId: guest.id });
    return { gw: await gatewayFor(q, guest.business_id), balance: (await guestAccount(q, guest.id)).balance };
  });
  if (!gw) throw new UserError("Online payment is not set up yet. Please pay at the desk.");
  if (!Number.isInteger(amount) || amount < 100) throw new UserError("Enter an amount of at least ₹1.");
  if (amount > balance) throw new UserError("That is more than you owe. Enter a smaller amount.");
  const id = randomUUID(), order = await gw.createOrder(amount, id);
  await asSystem((q) => q(`insert into app.payments (id,business_id,property_id,guest_id,amount_paise,method,status,razorpay_order_id)
    values ($1,$2,$3,$4,$5,'online','created',$6)`, [id, guest.business_id, guest.property_id, guest.id, amount, order]));
  return { order, keyId: gw.keyId, demo: gw.demo, amount };
}

export type Settled = "paid" | "already paid" | "not allowed" | "failed" | "pending" | "unknown";
/** Asks Razorpay what really happened, then records it once. Both the guest's browser and the webhook end up here. */
export async function settle(businessId: string, paymentId: string, gateway?: Gateway): Promise<Settled> {
  const gw = gateway ?? (await asSystem((q) => gatewayFor(q, businessId)));
  if (!gw) return "unknown";
  let p = await gw.fetchPayment(paymentId);
  const [row] = await asSystem((q) => q("select * from app.payments where razorpay_order_id=$1 and business_id=$2", [p.order_id, businessId]));
  if (!row || p.amount !== row.amount_paise || p.currency !== "INR") return "unknown";
  if (row.status === "paid") return "already paid";
  // A failed attempt leaves the order open, because the guest can try again on the same order.
  if (p.status === "failed" || p.status === "refunded") return "failed";
  const allowed = (p.method === "upi" && !(p.upi?.payer_account_type ?? "").includes("credit")) || (p.method === "card" && p.card?.type === "debit");
  if (!allowed) return "not allowed"; // Never captured, so Razorpay returns the money.
  if (p.status === "authorized") {
    try { p = await gw.capture(p.id, p.amount); }
    catch (e) { p = await gw.fetchPayment(p.id); if (p.status !== "captured") throw e; } // the webhook may have captured it first
  }
  if (p.status !== "captured") return "pending";
  const done = await asSystem((q) => q(`update app.payments set status='paid', method=$2, razorpay_payment_id=$3, paid_on=$4 where id=$1 and status<>'paid' returning id`,
    [row.id, p.method === "upi" ? "upi" : "debit card", p.id, today()]));
  return done.length ? "paid" : "already paid";
}
