import { randomUUID as id } from "node:crypto";
import type { Q } from "./db"; import { addDays, today } from "./calc"; import { cook, dish, ingredient, mondayOf, saveRecipe } from "./kitchen"; import { MEALS, UNITS, type Unit } from "./units";
type R = [string, number, Unit][];
const R20: Record<string, R> = {
  Idli: [["Idli rice", 2, "kg"], ["Urad dal", 600, "g"]], Sambar: [["Toor dal", 1, "kg"], ["Mixed vegetables", 2, "kg"], ["Tamarind", 100, "g"], ["Oil", 150, "ml"]], Poha: [["Poha", 1.6, "kg"], ["Onion", 800, "g"], ["Peanuts", 250, "g"], ["Oil", 200, "ml"]], Upma: [["Rava", 1.6, "kg"], ["Onion", 700, "g"], ["Oil", 250, "ml"]],
  Rice: [["Rice", 2.4, "kg"]], "Dal fry": [["Toor dal", 1.2, "kg"], ["Onion", 600, "g"], ["Tomato", 600, "g"], ["Oil", 150, "ml"]], "Aloo gobi": [["Potato", 2, "kg"], ["Cauliflower", 2, "kg"], ["Oil", 200, "ml"]], Rajma: [["Rajma", 1.6, "kg"], ["Onion", 800, "g"], ["Tomato", 1, "kg"], ["Oil", 200, "ml"]], Curd: [["Curd", 2, "litre"]],
  Chapati: [["Atta", 2.4, "kg"], ["Oil", 100, "ml"]], "Egg curry": [["Eggs", 40, "piece"], ["Onion", 1, "kg"], ["Tomato", 1, "kg"], ["Oil", 250, "ml"]] };
const WEEK: [string[], string[], string[]][] = [[["Idli + Sambar"], ["Rice + Dal fry + Aloo gobi"], ["Chapati + Rajma"]], [["Poha"], ["Rice + Sambar + Curd"], ["Chapati + Egg curry"]]];
/** Sample recipes, stock, a menu for this week and an open vote for next week. */
export async function seedKitchen(q: Q, b: string, p: string, by: string, guests: string[]) {
  const on = today(), week = mondayOf(on), people = guests.length, ds: Record<string, string> = {};
  for (const [n, r] of Object.entries(R20)) { ds[n] = await dish(q, b, n); const it = []; for (const [i, v, u] of r) it.push({ i: await ingredient(q, b, i, u), qty: v * UNITS[u][1] }); await saveRecipe(q, b, ds[n], 20, it); }
  const bill = id(), bought: [string, number, Unit, number][] = [["Rice", 25, "kg", 1375], ["Idli rice", 10, "kg", 480], ["Atta", 20, "kg", 840], ["Toor dal", 5, "kg", 750], ["Urad dal", 2, "kg", 260], ["Onion", 10, "kg", 350], ["Tomato", 4, "kg", 160], ["Potato", 10, "kg", 300], ["Oil", 5, "litre", 700], ["Eggs", 60, "piece", 420], ["Poha", 3, "kg", 165], ["Rava", 2, "kg", 90], ["Rajma", 3, "kg", 420], ["Mixed vegetables", 3, "kg", 150], ["Peanuts", 1, "kg", 140], ["Tamarind", 500, "g", 90], ["Cauliflower", 2, "kg", 80], ["Curd", 3, "litre", 180]];
  await q("insert into app.purchases (id,business_id,property_id,supplier,bought_on,total_paise,source,recorded_by) values ($1,$2,$3,'Sample Traders',$4,$5,'typed',$6)", [bill, b, p, addDays(week, -1), bought.reduce((a, x) => a + x[3] * 100, 0), by]);
  for (const [n, v, u, c] of bought) await q("insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind,cost_paise,purchase_id,on_date) values ($1,$2,$3,$4,'purchase',$5,$6,$7)", [b, p, await ingredient(q, b, n, u), v * UNITS[u][1], c * 100, bill, addDays(week, -1)]);
  for (const [n, v, u] of [["Rice", 10, "kg"], ["Oil", 2, "litre"]] as R) await q("insert into app.stock_levels (property_id,ingredient_id,business_id,low) values ($1,$2,$3,$4)", [p, await ingredient(q, b, n, u), b, v * UNITS[u][1]]);
  const menu = async (start: string, status: string, closes: string) => { const m = id(); await q("insert into app.menus (id,business_id,property_id,week_start,status,closes_on) values ($1,$2,$3,$4,$5,$6)", [m, b, p, start, status, closes]); return m; };
  const option = async (m: string, day: string, meal: string, pos: number, names: string[]) => { const o = id(); await q("insert into app.menu_options (id,business_id,property_id,menu_id,day,meal,position) values ($1,$2,$3,$4,$5,$6,$7)", [o, b, p, m, day, meal, pos]); for (const [k, n] of names.entries()) await q("insert into app.option_dishes values ($1,$2,$3,$4,$5)", [o, ds[n] ??= await dish(q, b, n), b, p, k]); return o; };
  const now = await menu(week, "final", addDays(week, -2));
  for (let i = 0; i < 7; i++) for (const [k, meal] of MEALS.entries()) {
    const day = addDays(week, i), names = i === 6 && k === 1 ? ["Veg biryani", "Curd"] : WEEK[i % 2][k][0].split(" + "), x = id(), sure = day <= addDays(on, 1) && !names.includes("Veg biryani"); await option(now, day, meal, 0, names);
    await q("insert into app.meals (id,business_id,property_id,menu_id,day,meal,people,status) values ($1,$2,$3,$4,$5,$6,$7,$8)", [x, b, p, now, day, meal, people, sure ? "confirmed" : "planned"]);
    for (const [j, n] of names.entries()) { const md = id(); await q("insert into app.meal_dishes (id,business_id,property_id,meal_id,dish_id,position) values ($1,$2,$3,$4,$5,$6)", [md, b, p, x, ds[n], j]);
      if (sure) await q("insert into app.meal_items select $1, r.ingredient_id, r.business_id, $2, round(r.qty*$3/20,3) from app.dish_items r where r.dish_id=$4", [md, p, people, ds[n]]);
      if (sure && (day < on || (day === on && k === 0))) await cook(q, md, { staff: by }); }
  }
  const next = addDays(week, 7), vote = await menu(next, "voting", addDays(next, -2) < on ? addDays(on, 1) : addDays(next, -2));
  for (let i = 0; i < 7; i++) for (const [k, meal] of MEALS.entries()) { const A = WEEK[i % 2][k][0].split(" + "), B = WEEK[(i + 1) % 2][k][0].split(" + "), o = [await option(vote, addDays(next, i), meal, 0, A), await option(vote, addDays(next, i), meal, 1, B)];
    for (const [j, g] of guests.slice(0, 11).entries()) await q("insert into app.votes values ($1,$2,$3,$4,$5)", [vote, addDays(next, i), meal, g, o[(j * 7 + i + k) % 3 ? 0 : 1]]); }
}
