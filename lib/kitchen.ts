import { randomUUID as id } from "node:crypto";
import type { Q } from "./db";
import { addDays, today, weekday } from "./calc";
import { UserError } from "./input";
import { UNITS, type Base, type Row, type Unit } from "./units";

export const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
const tidy = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** One option on each line; dishes in an option are joined with "+". */
export function parseOptions(text: string): string[][] {
  const out: string[][] = [];
  for (const line of text.split("\n")) {
    const seen = new Set<string>(), d = line.split("+").map(tidy).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
    if (d.some((x) => x.length > 80)) throw new UserError("Keep each dish name under 80 characters.");
    if (d.length) out.push(d);
  }
  if (out.length > 6 || out.some((o) => o.length > 10)) throw new UserError("Use up to 6 options for a meal, with up to 10 dishes in each.");
  return out;
}
/** Checks rows sent by a form. */
export function readRows(json: unknown, priced = false): Row[] {
  if (!Array.isArray(json) || json.length > 150) throw new UserError("The list could not be read. Refresh the page and try again.");
  const seen = new Set<string>(), rows: Row[] = [];
  for (const r of json) {
    const name = tidy(String(r?.name ?? "")), qty = Number(r?.qty), blank = r?.amount === "" || r?.amount == null, amount = blank ? null : Math.round(Number(r.amount) * 100);
    if (!name && !r?.qty) continue;
    if (!name || name.length > 80) throw new UserError("Give every ingredient a name.");
    if (!(qty > 0) || qty > 100000) throw new UserError(`Enter how much ${name} is needed.`);
    if (!Object.hasOwn(UNITS, r.unit)) throw new UserError(`Choose a unit for ${name}.`);
    if (priced && amount !== null && !(amount >= 0 && amount <= 1e8)) throw new UserError(`Check the price of ${name}.`);
    if (!priced && seen.has(name.toLowerCase())) throw new UserError(`${name} is listed twice. Put the full amount on one line.`);
    seen.add(name.toLowerCase()); rows.push({ name, qty, unit: r.unit as Unit, amount });
  }
  return rows;
}
const LABEL: Record<Base, string> = { g: "kg or g", ml: "litre or ml", pcs: "pieces" };
export async function ingredient(q: Q, business: string, name: string, unit: Unit) {
  const base = UNITS[unit][0], find = () => q("select id, name, unit from app.ingredients where business_id=$1 and lower(name)=lower($2)", [business, name]);
  let [i] = await find();
  if (!i) { await q("insert into app.ingredients (id,business_id,name,unit) values ($1,$2,$3,$4) on conflict do nothing", [id(), business, name, base]); [i] = await find(); }
  if (i.unit !== base) throw new UserError(`${i.name} is measured in ${LABEL[i.unit as Base]}. Change its unit.`);
  return i.id as string;
}
export async function dish(q: Q, business: string, name: string) {
  const find = () => q("select id from app.dishes where business_id=$1 and lower(name)=lower($2)", [business, name]);
  let [d] = await find();
  if (!d) { await q("insert into app.dishes (id,business_id,name) values ($1,$2,$3) on conflict do nothing", [id(), business, name]); [d] = await find(); }
  return d.id as string;
}
export async function saveRecipe(q: Q, business: string, dishId: string, people: number, items: { i: string; qty: number }[]) {
  await q("delete from app.dish_items where dish_id=$1", [dishId]);
  for (const x of items) await q("insert into app.dish_items (dish_id,ingredient_id,business_id,qty) values ($1,$2,$3,$4)", [dishId, x.i, business, x.qty]);
  await q("update app.dishes set base_people=$2 where id=$1", [dishId, people]);
}
/** Marks a dish as cooked and takes its ingredients out of stock, once. */
export async function cook(q: Q, mealDishId: string, by: { staff?: string; worker?: string }) {
  const [d] = await q(`update app.meal_dishes d set cooked_at=now(), cooked_staff=$2, cooked_worker=$3, cooked_for=app.eaters(m.id) from app.meals m
    where d.id=$1 and m.id=d.meal_id and m.status='confirmed' and m.day<=$4 and d.cooked_at is null returning d.id, m.day, d.cooked_for, m.people`, [mealDishId, by.staff ?? null, by.worker ?? null, today()]);
  if (!d) return false;
  await q(`insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind,cost_paise,meal_dish_id,on_date)
    select business_id, property_id, ingredient_id, -round(qty*$3::int/$4::int,3), 'used', round(qty*$3::int/$4::int*app.price(property_id,ingredient_id)::numeric)::int, meal_dish_id, $2 from app.meal_items where meal_dish_id=$1`, [mealDishId, d.day, d.cooked_for, d.people]);
  return true;
}
export async function uncook(q: Q, mealDishId: string) {
  const [d] = await q("update app.meal_dishes set cooked_at=null, cooked_staff=null, cooked_worker=null, cooked_for=null where id=$1 and cooked_at is not null returning id", [mealDishId]);
  if (!d) return false;
  await q(`insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind,cost_paise,meal_dish_id,on_date)
    select business_id, property_id, ingredient_id, -sum(qty), 'undo', -sum(cost_paise)::int, meal_dish_id, max(on_date) from app.stock_moves where meal_dish_id=$1 and kind in ('used','undo') group by 1,2,3,7 having sum(qty)<>0`, [mealDishId]);
  return true;
}
export type StockRow = { id: string; name: string; unit: Base; stock: number; low: number; price: number | null };
export const stockOf = (q: Q, pg: string) => q<StockRow>(`select i.id, i.name, i.unit, coalesce(sum(m.qty),0)::float8 stock, coalesce(max(l.low),0)::float8 low, app.price($1,i.id) price
  from app.ingredients i left join app.stock_moves m on m.ingredient_id=i.id and m.property_id=$1 left join app.stock_levels l on l.ingredient_id=i.id and l.property_id=$1 group by i.id order by i.name`, [pg]);
/** What the uncooked dishes need: confirmed amounts, or the saved recipe scaled to the people expected. */
export const needs = (q: Q, pg: string, from: string, to = "9999-12-31") => q<{ ingredient_id: string; qty: number; first: string }>(`
  with d as (select d.id, d.dish_id, m.day, m.people, app.eaters(m.id) eat, m.status from app.meal_dishes d join app.meals m on m.id=d.meal_id where d.property_id=$1 and d.cooked_at is null and m.day between $2 and $3),
  x as (select i.ingredient_id, i.qty*d.eat/d.people qty, d.day from d join app.meal_items i on i.meal_dish_id=d.id where d.status='confirmed'
    union all select r.ingredient_id, r.qty*d.eat/z.base_people, d.day from d join app.dishes z on z.id=d.dish_id join app.dish_items r on r.dish_id=z.id where d.status='planned')
  select ingredient_id, sum(qty)::float8 qty, min(day)::text first from x group by 1`, [pg, from, to]);
export function toBuy(stock: StockRow[], need: { ingredient_id: string; qty: number; first: string }[]) {
  const m = new Map(need.map((n) => [n.ingredient_id, n]));
  return stock.map((s) => { const n = m.get(s.id), want = (n?.qty ?? 0) + s.low; return { ...s, need: n?.qty ?? 0, first: n?.first ?? null, buy: Math.max(0, want - s.stock) }; }).filter((x) => x.buy > 0.01);
}
