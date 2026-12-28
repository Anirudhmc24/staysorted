import { asSystem } from "@/lib/db"; import { hmacHex, same, unseal } from "@/lib/crypto"; import { settle } from "@/lib/payments";
export async function POST(req: Request, { params }: { params: Promise<{ business: string }> }) {
  const { business } = await params, body = await req.text(); if (!/^[0-9a-f-]{36}$/.test(business) || body.length > 200_000) return new Response("Bad request", { status: 400 });
  const [a] = await asSystem((q) => q("select webhook_secret_enc s from app.payment_accounts where business_id=$1", [business]));
  if (!a || !same(hmacHex(unseal(a.s), body), req.headers.get("x-razorpay-signature") ?? "")) return new Response("Bad signature", { status: 401 });
  let id: unknown; try { id = JSON.parse(body)?.payload?.payment?.entity?.id; } catch { return new Response("Bad request", { status: 400 }); }
  if (typeof id !== "string") return Response.json({ ignored: true });
  // An error status makes Razorpay send this again later.
  try { return Response.json({ result: await settle(business, id) }); } catch (e) { console.error(e); return new Response("Try again", { status: 500 }); }
}
