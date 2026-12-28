// Shared by the server and the screens. Amounts are stored in g, ml or pieces.
export const UNITS = { kg: ["g", 1000], g: ["g", 1], litre: ["ml", 1000], ml: ["ml", 1], piece: ["pcs", 1], dozen: ["pcs", 12] } as const;
export type Unit = keyof typeof UNITS; export type Base = "g" | "ml" | "pcs";
export const MEALS = ["Breakfast", "Lunch", "Dinner"] as const;
const n = (x: number, d: number) => Number(x.toFixed(d)).toLocaleString("en-IN", { maximumFractionDigits: d });
export const amount = (qty: number, base: Base) => base === "pcs" ? `${n(Math.ceil(qty - 1e-6), 0)} pcs` : Math.abs(qty) >= 1000 ? `${n(qty / 1000, 2)} ${base === "g" ? "kg" : "litre"}` : `${n(qty, 0)} ${base}`;
export const niceUnit = (qty: number, base: Base): Unit => base === "pcs" ? "piece" : base === "g" ? (qty >= 1000 ? "kg" : "g") : qty >= 1000 ? "litre" : "ml";
/** The number to show in a box: whole pieces and grams, up to 3 decimals for kg and litres. */
export const inUnit = (qty: number, u: Unit) => { const v = qty / UNITS[u][1]; return u === "piece" ? String(Math.ceil(v - 1e-6)) : u === "g" || u === "ml" ? String(v < 10 ? Number(v.toFixed(1)) : Math.round(v)) : String(Number(v.toFixed(3))); };
export const scale = (qty: number, from: number, to: number) => (qty * to) / from;
export type Row = { name: string; qty: number; unit: Unit; amount?: number | null };
