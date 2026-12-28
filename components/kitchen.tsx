"use client";
import { useMemo, useRef, useState } from "react";
import { Form } from "@/components/client";
import type { Result } from "@/lib/input";
import { inUnit, niceUnit, UNITS, type Base, type Unit } from "@/lib/units";
type Action = (f: FormData) => Promise<Result | void>; type Known = { name: string; unit: Base };
type R = { k: number; name: string; qty: string; unit: Unit; each: number | null; amount?: string; unsure?: boolean };
let seq = 0; const blank = (): R => ({ k: ++seq, name: "", qty: "", unit: "kg", each: null, amount: "" });
const pool = (known: Known[], id: string) => <datalist id={id}>{known.map((k) => <option key={k.name} value={k.name} />)}</datalist>;
function Rows({ rows, set, known, people, priced }: { rows: R[]; set: (r: R[]) => void; known: Known[]; people?: number; priced?: boolean }) {
  const put = (k: number, p: Partial<R>) => set(rows.map((r) => { if (r.k !== k) return r; const n = { ...r, ...p, unsure: false };
    if (p.name !== undefined) { const f = known.find((x) => x.name.toLowerCase() === n.name.trim().toLowerCase()); if (f && UNITS[n.unit][0] !== f.unit) n.unit = f.unit === "g" ? "kg" : f.unit === "ml" ? "litre" : "piece"; }
    n.each = people && Number(n.qty) > 0 ? (Number(n.qty) * UNITS[n.unit][1]) / people : null; return n; }));
  return <div className="items">{rows.map((r) => <div key={r.k} className={`item ${priced ? "priced" : ""} ${r.unsure ? "unsure" : ""}`}>
    <input aria-label="Ingredient" placeholder="Ingredient" list="known" value={r.name} maxLength={80} onChange={(e) => put(r.k, { name: e.target.value })} />
    <input aria-label={`Amount of ${r.name || "ingredient"}`} placeholder="How much" inputMode="decimal" value={r.qty} onChange={(e) => put(r.k, { qty: e.target.value })} />
    <select aria-label="Unit" value={r.unit} onChange={(e) => put(r.k, { unit: e.target.value as Unit })}>{Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}</select>
    {priced ? <input aria-label={`Price of ${r.name || "item"} in rupees`} placeholder="₹ total" inputMode="decimal" value={r.amount} onChange={(e) => put(r.k, { amount: e.target.value })} /> : null}
    <button type="button" className="x" aria-label={`Remove ${r.name || "line"}`} onClick={() => set(rows.filter((x) => x.k !== r.k))}>×</button>{r.unsure ? <small>Hard to read. Check this line against the bill.</small> : null}</div>)}
    <button type="button" className="btn quiet" onClick={() => set([...rows, blank()])}>Add {priced ? "an item" : "an ingredient"}</button></div>;
}
const send = (rows: R[]) => rows.map(({ name, qty, unit, amount }) => ({ name, qty, unit, amount }));
export type DishIn = { id: string; name: string; saved: boolean; items: { name: string; unit: Base; each: number }[] };
/** Quantities follow the number of people. Changing one amount changes its share for each person. */
export function Quantities({ action, hidden, dishes, people: start, known, submit, meal }: { action: Action; hidden: Record<string, string>; dishes: DishIn[]; people: number; known: Known[]; submit: string; meal?: boolean }) {
  const [people, setPeople] = useState(String(start)), last = useRef(start);
  const [all, setAll] = useState<Record<string, R[]>>(() => Object.fromEntries(dishes.map((d) => [d.id, d.items.length ? d.items.map((i) => { const q = i.each * start, unit = niceUnit(q, i.unit); return { k: ++seq, name: i.name, unit, qty: inUnit(q, unit), each: i.each }; }) : [blank(), blank(), blank()]])));
  const resize = (v: string) => { setPeople(v); const n = Number(v); if (!(Number.isInteger(n) && n > 0)) return; last.current = n; setAll((a) => Object.fromEntries(Object.entries(a).map(([d, l]) => [d, l.map((r) => (r.each ? { ...r, qty: inUnit(r.each * n, r.unit) } : r))]))); };
  return <Form action={action} submit={submit} hidden={{ ...hidden, items: JSON.stringify(Object.fromEntries(Object.entries(all).map(([d, l]) => [d, send(l)]))) }}>{pool(known, "known")}
    <label style={{ maxWidth: 220 }}>{meal ? <>Number of people<small>Everyone, before skips</small></> : "Number of people"}<input name="people" type="number" min={1} max={2000} value={people} onChange={(e) => resize(e.target.value)} required /></label>
    {dishes.map((d) => <fieldset key={d.id} className="dish"><legend>{d.name}</legend>{!d.saved ? <p className="hint">New dish. Fill this in with the chef once, and it will be worked out for you next time.</p> : null}<Rows rows={all[d.id]} set={(r) => setAll({ ...all, [d.id]: r })} known={known} people={last.current} /></fieldset>)}
    {meal && dishes.some((d) => d.saved) ? <label className="check"><input type="checkbox" name="keep" />Use these amounts for the saved recipes too</label> : null}</Form>;
}
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const b = await createImageBitmap(file), s = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * s); c.height = Math.round(b.height * s);
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("image"))), "image/jpeg", 0.85));
}
export function BillForm({ save, scan, pg, known, today, canScan }: { save: Action; scan: Action; pg: string; known: Known[]; today: string; canScan: boolean }) {
  const [rows, setRows] = useState<R[]>([blank(), blank(), blank()]), [head, setHead] = useState({ supplier: "", date: today }), [bill, setBill] = useState<number | null>(null), [photo, setPhoto] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState<Result | null>(null), [pic, setPic] = useState("");
  const total = useMemo(() => rows.reduce((n, r) => n + (Number(r.amount) || 0), 0), [rows]), off = bill !== null && Math.abs(bill - total) >= 1;
  async function read(file?: File) {
    if (!file) return; if (rows.some((r) => r.name) && !confirm("Replace the items already entered?")) return;
    setBusy(true); setMsg(null); if (pic) URL.revokeObjectURL(pic); setPic(file.type.startsWith("image/") ? URL.createObjectURL(file) : "");
    try { const f = new FormData(); f.set("bill", await shrink(file).catch(() => file), "bill"); const r = await scan(f); if (!r || r.error) { setMsg(r ?? { error: "Try again." }); return; }
      const d = r.data; setRows(d.rows.map((x: any) => ({ ...x, k: ++seq, each: null }))); setHead({ supplier: d.supplier, date: d.date && d.date <= today ? d.date : today }); setBill(d.total); setPhoto(true);
      const n = d.rows.filter((x: any) => x.unsure).length; setMsg({ ok: d.note ?? `${d.rows.length} items read${n ? `, ${n} need a closer look` : ""}. Check every line before saving.` });
    } catch { setMsg({ error: "The bill could not be sent. Check your internet, or type it in." }); } finally { setBusy(false); }
  }
  return <div className="stack">{canScan ? <><label className="btn" style={{ width: "fit-content" }}>{busy ? "Reading the bill" : "Read a bill from a photo or PDF"}<input type="file" accept="image/*,application/pdf" disabled={busy} className="sr" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} /></label><p className="hint">Works with handwritten and printed bills. You check the result before it is saved, and the photo is not kept.</p></> : <p className="hint">Reading photos is not switched on, so type the bill below.</p>}
    <div role="status">{msg?.error ? <p className="msg error">{msg.error}</p> : msg?.ok ? <p className="note">{msg.ok}</p> : null}</div>{pic ? <details open><summary>Bill photo</summary><img src={pic} alt="The bill you chose" style={{ maxWidth: "100%", maxHeight: 420 }} /></details> : null}
    <Form action={async (f) => { const r = await save(f); if (r?.ok) { setRows([blank(), blank(), blank()]); setHead({ supplier: "", date: today }); setBill(null); setPhoto(false); setMsg(null); setPic(""); } return r; }} submit="Save bill" hidden={{ property_id: pg, items: JSON.stringify(send(rows)), source: photo ? "photo" : "typed" }}>{pool(known, "known")}
      <div className="fields"><label>Shop (optional)<input name="supplier" value={head.supplier} maxLength={80} onChange={(e) => setHead({ ...head, supplier: e.target.value })} /></label><label>Bill date<input type="date" name="bought_on" max={today} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} required /></label></div>
      <Rows rows={rows} set={setRows} known={known} priced /><p className="num"><b>Total ₹{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</b>{off ? <span className="msg error" style={{ display: "block", marginTop: 6 }}>The bill says ₹{bill!.toLocaleString("en-IN")}. Check for a missed item, a discount or a wrong price.</span> : null}</p>
      <label className="check"><input type="checkbox" name="again" />This is a separate bill with the same date and total as another</label></Form></div>;
}
