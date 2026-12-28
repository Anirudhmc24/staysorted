import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { as, asSystem, liteDriver, migrate, pgDriver, setDriver } from "@/lib/db";
import { seedIfEmpty } from "@/lib/seed"; import { cook, mondayOf, needs, parseOptions, readRows, stockOf, toBuy, uncook, ingredient } from "@/lib/kitchen"; import { amount, inUnit, scale } from "@/lib/units"; import { addDays, today } from "@/lib/calc"; import { readBill } from "@/lib/bill";
process.env.APP_SECRET = "x".repeat(40);
let d: any, owner: any, mgr: any, other: any, p: any, gs: any[], voting: any;
const denied = (x: Promise<any>) => expect(x).rejects.toMatchObject({ code: "42501" });
beforeAll(async () => {
  d = process.env.TEST_DATABASE_URL ? await pgDriver(process.env.TEST_DATABASE_URL) : await liteDriver(); setDriver(d); await migrate(d); await d.tx(seedIfEmpty);
  const s = (e: string) => asSystem((q) => q("select * from app.staff where email=$1", [e])).then((r) => r[0]); owner = await s("owner@example.com"); mgr = await s("manager@example.com"); other = await s("other-owner@example.com");
  [p] = await asSystem((q) => q("select * from app.properties where name like '%Kora%'")); gs = await asSystem((q) => q("select * from app.guests where property_id=$1", [p.id])); [voting] = await asSystem((q) => q("select * from app.menus where status='voting'"));
});
afterAll(async () => { vi.unstubAllGlobals(); await d.close(); });
it("refuses to set up inside another app's database", async () => { const x = await liteDriver(); await x.exec("create table public.weddings (id int)"); await expect(migrate(x)).rejects.toThrow("another app"); await x.close(); });
describe("working out amounts", () => {
  it("scales with people and shows sensible units", () => { expect(scale(2400, 20, 35)).toBe(4200); expect(amount(4200, "g")).toBe("4.2 kg"); expect(amount(850, "ml")).toBe("850 ml"); expect(amount(12.2, "pcs")).toBe("13 pcs"); expect(inUnit(20, "piece")).toBe("20"); expect(inUnit(2550, "kg")).toBe("2.55"); });
  it("reads menu lines", () => { expect(parseOptions("rice +  dal fry + Rice\n\nPoha")).toEqual([["Rice", "Dal fry"], ["Poha"]]); expect(mondayOf("2026-12-28")).toBe("2026-12-28"); expect(mondayOf("2027-01-03")).toBe("2026-12-28"); });
  it("refuses bad ingredient lines", () => { expect(() => readRows([{ name: "Rice", qty: "0", unit: "kg" }])).toThrow("how much"); expect(() => readRows([{ name: "Rice", qty: 1, unit: "bag" }])).toThrow("unit"); expect(() => readRows([{ name: "Rice", qty: 1, unit: "kg" }, { name: "rice", qty: 1, unit: "kg" }])).toThrow("twice"); expect(readRows([{ name: "", qty: "", unit: "kg" }])).toEqual([]); });
  it("will not mix weight with volume", async () => { await expect(as({ staff: owner.id }, (q) => ingredient(q, owner.business_id, "rice", "litre"))).rejects.toThrow("measured in kg"); });
});
describe("access", () => {
  it("keeps each business's kitchen separate", async () => { for (const t of ["ingredients", "dishes", "dish_items", "menus", "menu_options", "meals", "meal_dishes", "meal_items", "purchases", "stock_moves", "stock_levels"]) { expect(await as({ staff: other.id }, (q) => q(`select * from app.${t}`)), t).toHaveLength(0); expect(await as({}, (q) => q(`select * from app.${t}`)), t).toHaveLength(0); expect((await as({ staff: owner.id }, (q) => q(`select * from app.${t}`))).length, t).toBeGreaterThan(0); } });
  it("lets only the owner set the final menu, quantities and recipes", async () => {
    expect(await as({ staff: mgr.id }, (q) => q("update app.meals set people=1 returning id"))).toHaveLength(0); expect(await as({ staff: mgr.id }, (q) => q("update app.dishes set base_people=1 returning id"))).toHaveLength(0); expect(await as({ staff: mgr.id }, (q) => q("delete from app.meal_items returning qty"))).toHaveLength(0);
    const [x] = await asSystem((q) => q("select d.id, d.property_id, i.id ing from app.meal_dishes d, app.ingredients i limit 1")); await denied(as({ staff: mgr.id }, (q) => q("insert into app.meal_items values ($1,$2,$3,$4,5)", [x.id, x.ing, mgr.business_id, x.property_id])));
  });
  it("hides stock and drafts from guests", async () => { const me = { guest: gs[0].id }; for (const t of ["purchases", "stock_moves", "ingredients", "meal_items"]) expect(await as(me, (q) => q(`select * from app.${t}`)), t).toHaveLength(0); expect((await as(me, (q) => q("select status from app.menus"))).length).toBe(2); await asSystem((q) => q("update app.menus set status='draft' where id=$1", [voting.id])); expect((await as(me, (q) => q("select * from app.menu_options where menu_id=$1", [voting.id])))).toHaveLength(0); await asSystem((q) => q("update app.menus set status='voting' where id=$1", [voting.id])); });
});
describe("voting", () => {
  const vote = (g: string, o: string) => as({ guest: g }, (q) => q("select app.cast_vote($1) r", [o])).then((r) => r[0].r);
  it("counts one changeable vote for each guest and meal, without names", async () => {
    const o = await asSystem((q) => q("select * from app.menu_options where menu_id=$1 and day=$2 and meal='Lunch' order by position", [voting.id, voting.week_start])), g = gs.at(-1).id, count = async () => new Map((await as({ staff: mgr.id }, (q) => q("select * from app.vote_counts($1)", [voting.id]))).map((r) => [r.option_id, r.n])), a = await count(), n = (m: any, i: number) => m.get(o[i].id) ?? 0;
    expect(await vote(g, o[0].id)).toBe("ok"); expect(await vote(g, o[1].id)).toBe("ok"); const b = await count(); expect(n(b, 0)).toBe(n(a, 0)); expect(n(b, 1)).toBe(n(a, 1) + 1); expect(await as({ staff: owner.id }, (q) => q("select * from app.votes"))).toHaveLength(0); expect((await as({ guest: g }, (q) => q("select * from app.votes")))).toHaveLength(1); expect(await as({ staff: other.id }, (q) => q("select * from app.vote_counts($1)", [voting.id]))).toHaveLength(0);
    await denied(as({ guest: g }, (q) => q("insert into app.votes values ($1,$2,'Lunch',$3,$4)", [voting.id, voting.week_start, gs[0].id, o[0].id])));
  });
  it("refuses guests of another PG, and late votes", async () => {
    const [o] = await asSystem((q) => q("select id from app.menu_options where menu_id=$1", [voting.id])), [x] = await asSystem((q) => q("select id from app.guests where property_id<>$1", [p.id])); expect(await vote(x.id, o.id)).toBe("missing");
    await asSystem((q) => q("update app.menus set closes_on=$2 where id=$1", [voting.id, addDays(today(), -1)])); expect(await vote(gs[0].id, o.id)).toBe("closed"); await asSystem((q) => q("update app.menus set closes_on=$2 where id=$1", [voting.id, voting.closes_on]));
  });
});
describe("stock", () => {
  const level = async (i: string) => (await as({ staff: owner.id }, (q) => stockOf(q, p.id))).find((s) => s.id === i)!.stock;
  it("takes ingredients out once when a dish is done, and puts them back on undo", async () => {
    const [x] = await asSystem((q) => q("select d.id, i.ingredient_id, i.qty::float8 qty from app.meal_dishes d join app.meals m on m.id=d.meal_id join app.meal_items i on i.meal_dish_id=d.id where m.day=$1 and d.cooked_at is null", [today()])), before = await level(x.ingredient_id), go = () => as({ staff: mgr.id }, (q) => cook(q, x.id, { staff: mgr.id }));
    expect((await Promise.all([go(), go()])).sort()).toEqual([false, true]); expect(await level(x.ingredient_id)).toBeCloseTo(before - x.qty, 3); const [c] = await asSystem((q) => q("select sum(cost_paise)::int c from app.stock_moves where meal_dish_id=$1", [x.id])); expect(c.c).toBeGreaterThan(0);
    expect(await as({ staff: mgr.id }, (q) => uncook(q, x.id))).toBe(true); expect(await level(x.ingredient_id)).toBeCloseTo(before, 3); expect(await go()).toBe(true); expect(await level(x.ingredient_id)).toBeCloseTo(before - x.qty, 3); await as({ staff: mgr.id }, (q) => uncook(q, x.id)); expect(await level(x.ingredient_id)).toBeCloseTo(before, 3);
  });
  it("will not cook tomorrow's food or unconfirmed meals", async () => { const l = await asSystem((q) => q("select d.id from app.meal_dishes d join app.meals m on m.id=d.meal_id where m.day>$1 or m.status='planned'", [today()])); for (const x of l.slice(0, 6)) expect(await as({ staff: owner.id }, (q) => cook(q, x.id, { staff: owner.id }))).toBe(false); });
  it("lists only what is short, including the minimum to keep", () => { const s = (id: string, stock: number, low = 0) => ({ id, name: id, unit: "g" as const, stock, low, price: 1 }); expect(toBuy([s("a", 500), s("b", 100, 300), s("c", 900), s("d", -50)], [{ ingredient_id: "a", qty: 800, first: "x" }, { ingredient_id: "c", qty: 900, first: "x" }]).map((x) => [x.id, x.buy])).toEqual([["a", 300], ["b", 200], ["d", 50]]); });
  it("adds up what the menu still needs", async () => { const [rice] = await asSystem((q) => q("select id from app.ingredients where name='Rice'")), [e] = await asSystem((q) => q("select sum(2400*app.eaters(m.id)/20.0)::float8 t from app.meal_dishes d join app.meals m on m.id=d.meal_id join app.dishes z on z.id=d.dish_id where z.name='Rice' and d.cooked_at is null and m.day>=$1", [today()])), n = await as({ staff: owner.id }, (q) => needs(q, p.id, today())); expect(n.find((x) => x.ingredient_id === rice.id)?.qty ?? 0).toBeCloseTo(e.t ?? 0, 1); });
});
describe("skipping meals", () => {
  const skip = (g: string, d: string, m: string, on = true) => as({ guest: g }, (q) => q("select app.set_skip($1,$2,$3) r", [d, m, on])).then((r) => r[0].r);
  it("cooks and buys for fewer people, and undoes cleanly", async () => {
    await asSystem((q) => q("delete from app.meal_skips")); const day = addDays(today(), 1), [m] = await asSystem((q) => q("select * from app.meals where day=$1 and meal='Lunch' and property_id=$2", [day, p.id])), [md] = await asSystem((q) => q("select d.id, i.ingredient_id, i.qty::float8 qty from app.meal_dishes d join app.meal_items i on i.meal_dish_id=d.id where d.meal_id=$1 limit 1", [m.id]));
    const n = async () => (await as({ staff: owner.id }, (q) => needs(q, p.id, day, day))).find((x) => x.ingredient_id === md.ingredient_id)!.qty, before = await n(); expect(await skip(gs[0].id, day, "Lunch")).toBe("ok"); expect(await skip(gs[0].id, day, "Lunch")).toBe("ok"); expect(await skip(gs[1].id, day, "Lunch")).toBe("ok");
    const [e] = await as({ staff: mgr.id }, (q) => q("select app.eaters($1) e", [m.id])); expect(e.e).toBe(m.people - 2); expect(await n()).toBeCloseTo((before * (m.people - 2)) / m.people, 2);
    expect(await skip(gs[1].id, day, "Lunch", false)).toBe("ok");
  });
  it("counts guests who join or leave after the menu is confirmed", async () => {
    const day = addDays(today(), 1), [m] = await asSystem((q) => q("select * from app.meals where day=$1 and meal='Breakfast' and property_id=$2", [day, p.id])), n = async () => (await asSystem((q) => q("select app.planned($1) n", [m.id])))[0].n, g = gs[2], was = await n(); expect(was).toBe(m.people);
    await asSystem((q) => q("update app.guests set left_on=$2 where id=$1", [g.id, today()])); expect(await n()).toBe(was - 1); await asSystem((q) => q("update app.guests set left_on=null, joined_on=$2 where id=$1", [g.id, addDays(day, 1)])); expect(await n()).toBe(was - 1); await asSystem((q) => q("update app.guests set joined_on=$2 where id=$1", [g.id, g.joined_on])); expect(await n()).toBe(was);
  });
  it("closes when cooking starts, for past days, and once a dish is done", async () => {
    const on = today(); await asSystem((q) => q("update app.properties set dinner_from='00:00' where id=$1", [p.id])); expect(await skip(gs[0].id, on, "Dinner")).toBe("closed"); await asSystem((q) => q("update app.properties set breakfast_from='23:59', dinner_from='23:59' where id=$1", [p.id]));
    expect(await skip(gs[0].id, on, "Breakfast")).toBe("closed"); /* breakfast is already cooked in the sample */ expect(await skip(gs[0].id, addDays(on, -1), "Dinner")).toBe("closed"); expect(await skip(gs[0].id, addDays(on, 7), "Dinner")).toBe("closed"); await denied(as({ guest: gs[0].id }, (q) => q("insert into app.meal_skips values ($1,$2,$3,$4,'Lunch')", [gs[1].id, p.business_id, p.id, addDays(on, 2)])));
    expect(await as({ guest: gs[2].id }, (q) => q("select * from app.meal_skips"))).toHaveLength(0);
  });
  it("takes less stock when people skip", async () => {
    const on = today(), [x] = await asSystem((q) => q("select d.id, m.people, i.ingredient_id, i.qty::float8 qty from app.meal_dishes d join app.meals m on m.id=d.meal_id join app.meal_items i on i.meal_dish_id=d.id where m.day=$1 and m.meal='Dinner' and d.cooked_at is null limit 1", [on]));
    expect(await skip(gs[0].id, on, "Dinner")).toBe("ok"); await as({ staff: mgr.id }, (q) => cook(q, x.id, { staff: mgr.id })); const [u] = await asSystem((q) => q("select qty::float8 q from app.stock_moves where meal_dish_id=$1 and ingredient_id=$2 order by created_at desc limit 1", [x.id, x.ingredient_id])); expect(-u.q).toBeCloseTo((x.qty * (x.people - 1)) / x.people, 2);
    expect(await skip(gs[0].id, on, "Dinner", false)).toBe("closed"); expect(await as({ staff: mgr.id }, (q) => uncook(q, x.id))).toBe(true);
  });
});
describe("reading bills", () => {
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]), reply = (o: any, stop = "end_turn") => vi.stubGlobal("fetch", async (_u: string, r: any) => { sent = JSON.parse(r.body); return Response.json({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(o) }] }); }); let sent: any;
  it("fills the form and flags unclear lines", async () => {
    process.env.ANTHROPIC_API_KEY = "test"; reply({ is_bill: true, supplier: "Shop", date: "2026-12-27", total: 500, items: [{ name: "Rice", quantity: 5, unit: "kg", amount: 300, unsure: false }, { name: "Dal", quantity: null, unit: "kg", amount: 200, unsure: false }] });
    const b = await readBill(png, ["Rice"]); expect(b.rows.map((r) => [r.name, r.qty, r.unsure])).toEqual([["Rice", "5", false], ["Dal", "", true]]); expect(sent.messages[0].content[0]).toMatchObject({ type: "image", source: { media_type: "image/png" } }); expect(sent.output_config.format.type).toBe("json_schema");
    await readBill(Buffer.from("%PDF-1.7 padding padding"), []); expect(sent.messages[0].content[0].type).toBe("document");
  });
  it("explains when it cannot read", async () => { await expect(readBill(Buffer.from("hello there, not an image"), [])).rejects.toThrow("Choose a photo"); reply({ is_bill: false, supplier: "", date: "", total: null, items: [] }); await expect(readBill(png, [])).rejects.toThrow("No items"); reply({}, "max_tokens"); await expect(readBill(png, [])).rejects.toThrow("not be read fully"); delete process.env.ANTHROPIC_API_KEY; });
});
