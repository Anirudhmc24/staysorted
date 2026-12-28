import { addDays, today } from "./calc";
export class UserError extends Error {}
export type Result = { ok?: string; error?: string; data?: any };
const bad = (m: string): never => { throw new UserError(m); };
export const str = (f: FormData, k: string, label: string, max = 200, required = true) => {
  const v = String(f.get(k) ?? "").trim();
  if (required && !v) bad(`Enter ${label}.`);
  if (v.length > max) bad(`Keep ${label} under ${max} characters.`);
  return v;
};
export const uuid = (f: FormData, k: string, label = "an option") => { const v = String(f.get(k) ?? ""); return /^[0-9a-f-]{36}$/.test(v) ? v : bad(`Choose ${label}.`); };
export const uuidOrNull = (f: FormData, k: string) => (f.get(k) ? uuid(f, k) : null);
export const int = (f: FormData, k: string, label: string, min: number, max: number) => {
  const n = Number(String(f.get(k) ?? "").trim() || NaN); return Number.isInteger(n) && n >= min && n <= max ? n : bad(`Enter ${label} from ${min} to ${max}.`);
};
export const money = (f: FormData, k: string, label: string, min = 1) => {
  const n = Math.round(Number(String(f.get(k) || (min ? "" : "0")).replace(/[₹,\s]/g, "") || (min ? NaN : 0)) * 100);
  return Number.isInteger(n) && n >= min * 100 && n <= 1e9 ? n : bad(`Enter ${label} in rupees.`);
};
export const date = (f: FormData, k: string, label: string) => {
  const v = String(f.get(k) ?? ""); return /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v) ? v : bad(`Choose ${label}.`);
};
export const time = (f: FormData, k: string) => { const v = String(f.get(k) ?? "").slice(0, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : bad("Choose when cooking starts for each meal."); };
/** New guests join around now; guests already staying joined in the past. */
export function checkJoined(joined: string | null, kind: string) {
  if (!joined) return; const on = today();
  if (joined > addDays(on, 60)) bad("Choose a joining date within the next 60 days.");
  if (kind === "new" ? joined < addDays(on, -60) : joined < "2000-01-01") bad(kind === "new" ? "That date is more than 60 days ago. Ask the manager for an 'already staying' link." : "Check the year of the joining date.");
  if (kind !== "new" && joined > on) bad("Choose the date you first moved in. It cannot be in the future.");
}
export const phone = (f: FormData, k: string, label: string) => {
  const raw = String(f.get(k) ?? "").replace(/[\s()-]/g, "");
  if (/^\+\d{8,15}$/.test(raw)) return raw;
  const d = raw.replace(/^0/, "").replace(/^91(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(d) ? "+91" + d : bad(`Enter a 10-digit mobile number for ${label}.`);
};
/** Name, phone, second contact, address and ID, in the order the guests table expects. */
export const guestDetails = (f: FormData) => { const last4 = str(f, "id_last4", "the last 4 characters", 4, false); if (last4 && !/^[A-Za-z0-9]{4}$/.test(last4)) bad("Enter only the last 4 characters of the ID.");
  return [str(f, "name", "the guest's name", 100), phone(f, "phone", "the guest"), str(f, "secondary_name", "a second contact", 100), str(f, "secondary_relation", "the relation", 40, false), phone(f, "secondary_phone", "the second contact"), str(f, "home_address", "the home address", 400, false), str(f, "id_type", "the ID type", 40, false), last4]; };
export const oneOf = <T extends string>(f: FormData, k: string, list: readonly T[], label = "an option") => {
  const v = String(f.get(k)) as T; return list.includes(v) ? v : bad(`Choose ${label}.`);
};
/** Turns expected problems into a message for the form, and hides unexpected ones. */
export async function attempt(fn: () => Promise<Result | void>): Promise<Result> {
  try { return (await fn()) ?? { ok: "Saved" }; }
  catch (e: any) {
    if (typeof e?.digest === "string" && e.digest.startsWith("NEXT_")) throw e;
    if (e instanceof UserError) return { error: e.message };
    if (e?.code === "23505") return { error: e.constraint === "one_guest_per_bed" ? "That bed was just taken. Choose another." : "That already exists. Use a different name, email or date." };
    if (e?.code === "42501") return { error: "You do not have access to change this." };
    console.error(e);
    return { error: "That did not work. Check your connection and try again." };
  }
}
/** A drawn signature: lines on a 600 by 220 box, as made by the sign pad. */
export const signature = (f: FormData) => {
  const v = String(f.get("signature") ?? ""); if (!v) bad("Draw your signature in the box.");
  if (!/^(M\d{1,3} \d{1,3}(L\d{1,3} \d{1,3})*)+$/.test(v) || v.length > 20000) bad("The signature could not be read. Clear it and sign again.");
  if (v.length < 60 || (v.match(/L/g) ?? []).length < 6) bad("That signature is too short. Clear it and sign in full."); return v;
};
