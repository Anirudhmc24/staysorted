// Pure calculations. Dates are 'YYYY-MM-DD' strings in Indian time; money is whole paise.
export const today = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 864e5);
export const weekday = (d: string) => new Date(ms(d)).getUTCDay();
export const monthOf = (d: string) => d.slice(0, 7);
export const daysIn = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
/** The date rent falls in a given month. Someone who joined on the 31st pays on the last day of shorter months. */
const anchor = (y: number, m: number, day: number) => { const d = new Date(Date.UTC(y, m - 1, 1)), month = d.toISOString().slice(0, 7); return `${month}-${String(Math.min(day, daysIn(month))).padStart(2, "0")}`; };
const parts = (d: string) => d.split("-").map(Number) as [number, number, number];
export const nextRentDate = (joined: string, after: string) => { const [y, m] = parts(after), day = parts(joined)[2], a = anchor(y, m, day); return a > after ? a : anchor(y, m + 1, day); };
export const lastRentDate = (joined: string, on: string) => { const [y, m] = parts(on), day = parts(joined)[2], a = anchor(y, m, day); return a <= on ? a : anchor(y, m - 1, day); };
export type Cycle = { from: string; to: string; days: number };
/** Rent periods starting up to a date. If charging starts between two rent dates, the first period is shorter. */
export function rentCycles(joined: string, from: string, upto: string): Cycle[] {
  const out: Cycle[] = [];
  for (let s = from; s <= upto; ) { const next = nextRentDate(joined, s); out.push({ from: s, to: addDays(next, -1), days: daysBetween(lastRentDate(joined, s), next) }); s = next; }
  return out;
}
/** Rent for one period, by the day if it starts late or ends early. Rounded to a whole rupee. */
export function cycleRent(rent: number, c: Cycle, end: string | null) {
  const n = Math.max(0, daysBetween(c.from, end && end < c.to ? end : c.to) + 1); return n >= c.days ? rent : Math.round((rent * n) / c.days / 100) * 100;
}
export type Charge = { amount_paise: number; due_on: string };
export type PayStatus = "paid" | "part paid" | "due" | "overdue";
/** Payments settle the oldest dues first. */
export function account(charges: Charge[], paid: number, on: string) {
  let left = paid, overdue = 0, balance = 0, part = false; let next: string | null = null, since: string | null = null;
  for (const c of [...charges].sort((a, b) => a.due_on.localeCompare(b.due_on))) {
    const used = Math.min(left, c.amount_paise), open = c.amount_paise - used; left -= used;
    if (!open) continue;
    balance += open; next ??= c.due_on; if (used) part = true;
    if (c.due_on < on) { overdue += open; since ??= c.due_on; }
  }
  const status: PayStatus = !balance ? "paid" : overdue ? "overdue" : part ? "part paid" : "due";
  return { balance, overdue, since, next, advance: left, status };
}
export const worst = (s: PayStatus[]): PayStatus => (["overdue", "part paid", "due", "paid"] as const).find((x) => s.includes(x)) ?? "paid";
export function noticeCheck(on: string, leaving: string, noticeDays: number) {
  const earliest = addDays(on, noticeDays); return { earliest, shortBy: Math.max(0, daysBetween(leaving, earliest)) };
}
export const bedState = (b: { guest_id: string | null; expected_vacate_on: string | null }) =>
  !b.guest_id ? "vacant" as const : b.expected_vacate_on ? "leaving" as const : "occupied" as const;
export const rupees = (p: number) => "₹" + (p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const niceDate = (d: string) => new Date(ms(d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const shortDate = (d: string) => new Date(ms(d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
export const monthName = (m: string) => new Date(ms(`${m}-01`)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const sharingName = (n: number) => ["", "Single", "Double", "Triple", "Four"][n] ? `${["", "Single", "Double", "Triple", "Four"][n]} sharing`.replace("Single sharing", "Single room") : `${n} sharing`;
export const phoneLabel = (p: string) => p.replace(/^\+91(\d{5})(\d{5})$/, "$1 $2");
export const whatsapp = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
