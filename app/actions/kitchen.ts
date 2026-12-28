"use server";
import { randomUUID as id } from "node:crypto";
import { as, asSystem, type Q } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { attempt, date, int, phone, str, UserError, uuid } from "@/lib/input";
import { addDays, niceDate, today } from "@/lib/calc";
import { cook, dish, ingredient, mondayOf, parseOptions, readRows, saveRecipe as storeRecipe, uncook } from "@/lib/kitchen";
import { MEALS, scale, UNITS, type Row } from "@/lib/units";
import { readBill } from "@/lib/bill";
import { BOTH, one, run } from "@/lib/run";

const parse = (f: FormData, k: string) => { try { return JSON.parse(String(f.get(k))); } catch { throw new UserError("The list could not be read. Refresh the page and try again."); } };
const menuOf = async (q: Q, f: FormData, status: string) => {
  const m = one(await q("select * from app.menus where id=$1", [uuid(f, "menu_id")]), "menu");
  if (m.status !== status) throw new UserError("This menu has moved on. Refresh the page."); return m;
};
const resolve = async (q: Q, b: string, rows: Row[]) => { const out: { i: string; qty: number }[] = []; for (const r of rows) out.push({ i: await ingredient(q, b, r.name, r.unit), qty: Math.round(r.qty * UNITS[r.unit][1] * 1000) / 1000 }); return out; };

/* Menu and voting */
export async function saveMenu(f: FormData) {
  return run(BOTH, async (q) => {
    const p = one(await q("select * from app.properties where id=$1", [uuid(f, "property_id")]), "PG"), week = date(f, "week_start", "the week"), open = f.get("open") === "1", on = today();
    if (mondayOf(week) !== week || week < addDays(on, -7) || week > addDays(on, 60)) throw new UserError("Choose a week within the next two months.");
    let [m] = await q("select * from app.menus where property_id=$1 and week_start=$2 for update", [p.id, week]);
    if (m && m.status !== "draft") throw new UserError("Voting has already started for this week. Refresh the page.");
    if (!m) { m = { id: id() }; await q("insert into app.menus (id,business_id,property_id,week_start) values ($1,$2,$3,$4)", [m.id, p.business_id, p.id, week]); }
    await q("delete from app.menu_options where menu_id=$1", [m.id]);
    let count = 0;
    for (let d = 0; d < 7; d++) for (const meal of MEALS) for (const [pos, names] of parseOptions(String(f.get(`${d}-${meal}`) ?? "")).entries()) {
      const o = id(); count++;
      await q("insert into app.menu_options (id,business_id,property_id,menu_id,day,meal,position) values ($1,$2,$3,$4,$5,$6,$7)", [o, p.business_id, p.id, m.id, addDays(week, d), meal, pos]);
      for (const [k, n] of names.entries()) await q("insert into app.option_dishes (option_id,dish_id,business_id,property_id,position) values ($1,$2,$3,$4,$5) on conflict do nothing", [o, await dish(q, p.business_id, n), p.business_id, p.id, k]);
    }
    if (!open) return { ok: "Menu saved. Guests cannot see it yet." };
    if (!count) throw new UserError("Add dishes for at least one meal first.");
    const closes = date(f, "closes_on", "the last day to vote");
    if (closes < on) throw new UserError("Choose today or a later date for the last day to vote.");
    await q("update app.menus set status='voting', closes_on=$2 where id=$1", [m.id, closes]);
    return { ok: "Voting is open." };
  });
}
export async function backToDraft(f: FormData) {
  return run(BOTH, async (q) => { const m = await menuOf(q, f, "voting"); await q("select app.clear_votes($1)", [m.id]); await q("update app.menus set status='draft' where id=$1", [m.id]); return { ok: "Voting stopped. You can edit the menu." }; });
}
async function addMeal(q: Q, m: any, day: string, meal: string, people: number, dishes: string[]) {
  const x = id(); await q("insert into app.meals (id,business_id,property_id,menu_id,day,meal,people) values ($1,$2,$3,$4,$5,$6,$7)", [x, m.business_id, m.property_id, m.id, day, meal, people]);
  for (const [k, d] of dishes.entries()) await q("insert into app.meal_dishes (id,business_id,property_id,meal_id,dish_id,position) values ($1,$2,$3,$4,$5,$6)", [id(), m.business_id, m.property_id, x, d, k]);
}
export async function finalizeMenu(f: FormData) {
  return run(["owner"], async (q) => {
    const people = int(f, "people", "the number of people", 1, 2000), m = await menuOf(q, f, "voting");
    const opts = await q("select o.id, o.day, o.meal, array_agg(d.dish_id::text order by d.position) dishes from app.menu_options o join app.option_dishes d on d.option_id=o.id where o.menu_id=$1 group by o.id", [m.id]);
    if (!(await q("update app.menus set status='final' where id=$1 and status='voting' returning id", [m.id])).length) throw new UserError("This menu is already final.");
    for (const slot of new Set(opts.map((o) => `${o.day} ${o.meal}`))) {
      const o = opts.find((x) => x.id === f.get(slot) && `${x.day} ${x.meal}` === slot); if (!o) { const [d, ml] = slot.split(" "); throw new UserError(`Choose an option for ${ml.toLowerCase()} on ${niceDate(d)}.`); }
      await addMeal(q, m, o.day, o.meal, people, o.dishes);
    }
    return { ok: "Menu is final. Now confirm the quantities." };
  });
}
const mealOf = async (q: Q, f: FormData) => {
  const m = one(await q("select * from app.meals where id=$1 for update", [uuid(f, "meal_id")]), "meal");
  if ((await q("select 1 from app.meal_dishes where meal_id=$1 and cooked_at is not null", [m.id])).length) throw new UserError("Part of this meal is already done. Undo that first."); return m;
};
export async function changeMeal(f: FormData) {
  return run(["owner"], async (q) => {
    const m = await mealOf(q, f), names = parseOptions(str(f, "dishes", "the dishes", 900)); if (names.length !== 1) throw new UserError("Write the dishes on one line, with + between them.");
    // Removed dishes may have been cooked and undone before, so their stock history must stay linked.
    const keep: string[] = []; for (const n of names[0]) keep.push(await dish(q, m.business_id, n));
    if ((await q("select 1 from app.stock_moves s join app.meal_dishes d on d.id=s.meal_dish_id where d.meal_id=$1 and not d.dish_id=any($2::uuid[])", [m.id, keep])).length) throw new UserError("A dish here was marked done and undone, so it cannot be removed. Add dishes instead.");
    await q("delete from app.meal_items where meal_dish_id in (select id from app.meal_dishes where meal_id=$1)", [m.id]);
    await q("delete from app.meal_dishes where meal_id=$1 and not dish_id=any($2::uuid[])", [m.id, keep]);
    for (const [k, d] of keep.entries()) await q("insert into app.meal_dishes (id,business_id,property_id,meal_id,dish_id,position) values ($1,$2,$3,$4,$5,$6) on conflict (meal_id,dish_id) do nothing", [id(), m.business_id, m.property_id, m.id, d, k]);
    await q("update app.meals set status='planned' where id=$1", [m.id]); return { ok: "Dishes changed. Confirm the quantities again." };
  });
}

/* Quantities */
async function confirm(q: Q, meal: any, people: number, list: { md: string; items: { i: string; qty: number }[] }[]) {
  for (const d of list) {
    await q("delete from app.meal_items where meal_dish_id=$1", [d.md]);
    for (const x of d.items) await q("insert into app.meal_items (meal_dish_id,ingredient_id,business_id,property_id,qty) values ($1,$2,$3,$4,$5)", [d.md, x.i, meal.business_id, meal.property_id, x.qty]);
  }
  await q("update app.meals set status='confirmed', people=$2 where id=$1", [meal.id, people]);
}
export async function confirmMeal(f: FormData) {
  return run(["owner"], async (q) => {
    const m = await mealOf(q, f), people = int(f, "people", "the number of people", 1, 2000), sent = parse(f, "items"), keep = f.get("keep") === "on";
    const ds = await q("select d.id, z.id dish_id, z.name, z.base_people from app.meal_dishes d join app.dishes z on z.id=d.dish_id where d.meal_id=$1 order by d.position", [m.id]), list = [];
    for (const d of ds) {
      const items = await resolve(q, m.business_id, readRows(sent?.[d.id])); if (!items.length) throw new UserError(`Add the ingredients for ${d.name}.`);
      list.push({ md: d.id, items }); if (keep || !d.base_people) await storeRecipe(q, m.business_id, d.dish_id, people, items);
    }
    await confirm(q, m, people, list); return { ok: "Quantities confirmed and recipe saved for next time." };
  });
}
export async function confirmReady(f: FormData) {
  return run(["owner"], async (q) => {
    const menu = await menuOf(q, f, "final"), people = int(f, "people", "the number of people", 1, 2000); let n = 0;
    for (const m of await q("select * from app.meals where menu_id=$1 and status='planned' and day>=$2 for update", [menu.id, today()])) {
      const rows = await q("select d.id md, z.base_people base, r.ingredient_id i, r.qty::float8 qty from app.meal_dishes d join app.dishes z on z.id=d.dish_id left join app.dish_items r on r.dish_id=z.id where d.meal_id=$1", [m.id]);
      if (rows.some((r) => !r.base || !r.i)) continue;
      const by = new Map<string, { i: string; qty: number }[]>(); for (const r of rows) by.set(r.md, [...(by.get(r.md) ?? []), { i: r.i, qty: Math.max(0.001, Math.round(scale(r.qty, r.base, people) * 1000) / 1000) }]);
      await confirm(q, m, people, [...by].map(([md, items]) => ({ md, items }))); n++;
    }
    if (!n) throw new UserError("No meals are ready. Fill in the dishes that have no saved recipe."); return { ok: `${n} meal${n > 1 ? "s" : ""} confirmed for ${people} people.` };
  });
}
export async function saveRecipe(f: FormData) {
  return run(["owner"], async (q, me) => {
    const d = one(await q("select * from app.dishes where id=$1", [uuid(f, "dish_id")]), "dish"), items = await resolve(q, me.business_id, readRows(parse(f, "items")?.[d.id])); if (!items.length) throw new UserError("Add at least one ingredient.");
    await storeRecipe(q, me.business_id, d.id, int(f, "people", "the number of people", 1, 2000), items); return { ok: "Recipe saved. Meals already confirmed keep their quantities." };
  });
}

/* Cooking */
export async function markDone(f: FormData) {
  return run(BOTH, async (q, me) => { if (!(await cook(q, uuid(f, "meal_dish_id"), { staff: me.id }))) throw new UserError("This dish is already done, or its quantities are not confirmed yet."); return { ok: "Done. Stock updated." }; });
}
export async function markDay(f: FormData) {
  return run(BOTH, async (q, me) => {
    const m = await menuOf(q, f, "final"), day = date(f, "day", "the day"); let n = 0; if (day > today()) throw new UserError("That day has not come yet.");
    for (const d of await q("select d.id from app.meal_dishes d join app.meals x on x.id=d.meal_id where x.menu_id=$1 and x.day=$2 and x.status='confirmed' and d.cooked_at is null", [m.id, day])) if (await cook(q, d.id, { staff: me.id })) n++;
    if (!n) throw new UserError("Nothing is left to mark. Meals need confirmed quantities first."); return { ok: `${n} dishes done. Stock updated.` };
  });
}
export async function undoDone(f: FormData) { return run(BOTH, async (q) => { if (!(await uncook(q, uuid(f, "meal_dish_id")))) throw new UserError("This dish is not marked done."); return { ok: "Undone. Ingredients are back in stock." }; }); }

/* Stock */
export async function addBill(f: FormData) {
  return run(BOTH, async (q, me) => {
    const p = one(await q("select * from app.properties where id=$1", [uuid(f, "property_id")]), "PG"), on = date(f, "bought_on", "the bill date"), rows = readRows(parse(f, "items"), true), supplier = str(f, "supplier", "the shop name", 80, false);
    if (!rows.length) throw new UserError("Add at least one item."); if (on > today()) throw new UserError("The bill date cannot be in the future.");
    const total = rows.reduce((n, r) => n + (r.amount ?? 0), 0);
    if (total && f.get("again") !== "on" && (await q("select 1 from app.purchases where property_id=$1 and bought_on=$2 and total_paise=$3 and cancelled_at is null", [p.id, on, total])).length) throw new UserError("A bill with this date and total is already saved. Tick the box if this is a different bill.");
    const b = id(); await q("insert into app.purchases (id,business_id,property_id,supplier,bought_on,total_paise,source,recorded_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [b, p.business_id, p.id, supplier, on, total, f.get("source") === "photo" ? "photo" : "typed", me.id]);
    for (const r of rows) await q("insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind,cost_paise,purchase_id,on_date) values ($1,$2,$3,$4,'purchase',$5,$6,$7)", [p.business_id, p.id, await ingredient(q, p.business_id, r.name, r.unit), r.qty * UNITS[r.unit][1], r.amount, b, on]);
    return { ok: `Bill saved. ${rows.length} item${rows.length > 1 ? "s" : ""} added to stock.` };
  });
}
export async function cancelBill(f: FormData) {
  return run(BOTH, async (q) => {
    const b = one(await q("update app.purchases set cancelled_at=now() where id=$1 and cancelled_at is null returning id", [uuid(f, "purchase_id")]), "bill");
    await q("insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind,purchase_id) select business_id,property_id,ingredient_id,-qty,'cancelled',purchase_id from app.stock_moves where purchase_id=$1 and kind='purchase'", [b.id]);
    return { ok: "Bill cancelled. Its items are out of stock again." };
  });
}
export async function setStock(f: FormData) {
  return run(BOTH, async (q) => {
    const p = one(await q("select * from app.properties where id=$1", [uuid(f, "property_id")]), "PG"), i = one(await q("select * from app.ingredients where id=$1", [uuid(f, "ingredient_id")]), "ingredient");
    const read = (k: string, label: string) => { const v = Number(String(f.get(k) ?? "").trim() || NaN), u = String(f.get("unit")) as keyof typeof UNITS; if (!(v >= 0 && v <= 100000) || !Object.hasOwn(UNITS, u) || UNITS[u][0] !== i.unit) throw new UserError(`Enter ${label}.`); return v * UNITS[u][1]; };
    if (f.get("low") != null && f.get("low") !== "") await q("insert into app.stock_levels (property_id,ingredient_id,business_id,low) values ($1,$2,$3,$4) on conflict (property_id,ingredient_id) do update set low=excluded.low", [p.id, i.id, p.business_id, read("low", "the amount to always keep")]);
    if (f.get("count") != null && f.get("count") !== "") await q("insert into app.stock_moves (business_id,property_id,ingredient_id,qty,kind) select $1,$2,$3,$4-coalesce(sum(qty),0),'count' from app.stock_moves where property_id=$2 and ingredient_id=$3", [p.business_id, p.id, i.id, read("count", "the amount you counted")]);
    return { ok: "Stock saved." };
  });
}
export async function scanBill(f: FormData) {
  return attempt(async () => {
    const me = await requireStaff(), file = f.get("bill"); if (!(file instanceof File) || !file.size) throw new UserError("Choose a photo or PDF of the bill."); if (file.size > 3_500_000) throw new UserError("Choose a file smaller than 3.5 MB.");
    const [n] = await asSystem((q) => q("insert into app.bill_scans values ($1,$2,1) on conflict (business_id,on_date) do update set n=app.bill_scans.n+1 returning n", [me.business_id, today()]));
    if (n.n > 40) throw new UserError("You have read 40 bills today. Type this one, or try again tomorrow.");
    const known = await as({ staff: me.id }, (q) => q("select name from app.ingredients order by name")); return { data: await readBill(Buffer.from(await file.arrayBuffer()), known.map((k) => k.name)) };
  });
}

/* Vendors */
export async function addVendor(f: FormData) {
  return run(BOTH, async (q, me) => {
    const tel = phone(f, "phone", "the vendor"), [had] = await q("select name from app.vendors where active and phone=$1", [tel]); if (had) throw new UserError(`${had.name} already has this number.`);
    const name = str(f, "name", "the vendor's name", 80); await q("insert into app.vendors (id,business_id,name,phone,supplies) values ($1,$2,$3,$4,$5)", [id(), me.business_id, name, tel, str(f, "supplies", "what they supply", 80, false)]); return { ok: `${name} is saved.` };
  });
}
export async function removeVendor(f: FormData) { return run(BOTH, async (q) => { one(await q("update app.vendors set active=false where id=$1 returning id", [uuid(f, "vendor_id")]), "vendor"); return { ok: "Vendor removed." }; }); }
