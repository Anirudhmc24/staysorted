import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isDemo } from "./db";
import { appSecret } from "./env";

function key(purpose: string) {
  const s = appSecret() || (isDemo() ? "demo-only-secret-used-with-sample-data" : "");
  if (s.length < 32) throw new Error("APP_SECRET must be at least 32 characters. See .env.example.");
  return Buffer.from(hkdfSync("sha256", s, "staysorted", purpose, 32));
}
export const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmacHex = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("hex");
const mac = (purpose: string, s: string) => createHmac("sha256", key(purpose)).update(s).digest("base64url");

export function sign(purpose: string, data: object, days: number) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + days * 864e5 })).toString("base64url");
  return `${body}.${mac(purpose, body)}`;
}
export function unsign<T>(purpose: string, token?: string): T | null {
  const [body, m] = (token ?? "").split(".");
  if (!body || !m || !same(m, mac(purpose, body))) return null;
  try { const d = JSON.parse(Buffer.from(body, "base64url").toString()); return d.exp > Date.now() ? d : null; } catch { return null; }
}
export function seal(text: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key("seal"), iv);
  const out = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]).toString("base64");
}
export function unseal(b64: string) {
  const b = Buffer.from(b64, "base64"), d = createDecipheriv("aes-256-gcm", key("seal"), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export function hashSecret(s: string) { const salt = randomBytes(16).toString("hex"); return `${salt}:${scryptSync(s, salt, 32).toString("hex")}`; }
export function checkSecret(s: string, h: string) { const [salt, v] = h.split(":"); return !!v && same(scryptSync(s, salt, 32).toString("hex"), v); }
/** Easy-to-read random code (no 0/O or 1/I/L). */
export function code(n: number) { const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let out = ""; while (out.length < n) { const b = randomBytes(1)[0]; if (b < 248) out += a[b % 31]; } return out; }

export const guestToken = (id: string, version: number) => `${id.replaceAll("-", "")}.${mac("guest-link", `${id}:${version}`).slice(0, 24)}`;
export function guestIdFrom(token: string) {
  const m = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})\.[\w-]{24}$/.exec(token);
  return m ? m.slice(1).join("-") : null;
}
export const inviteToken = (id: string) => `${id.replaceAll("-", "")}.${mac("invite-link", id).slice(0, 24)}`;
export function inviteIdFrom(token: string) { const id = guestIdFrom(token); return id && same(token, inviteToken(id)) ? id : null; }
