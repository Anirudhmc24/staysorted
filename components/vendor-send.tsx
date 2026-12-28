"use client";
import { useState } from "react"; import { whatsapp } from "@/lib/calc";
type V = { id: string; name: string; phone: string; supplies: string };
export function VendorSend({ vendors, items, place }: { vendors: V[]; items: { id: string; name: string; qty: string }[]; place: string }) {
  const [v, setV] = useState(vendors[0].id), [off, setOff] = useState<string[]>([]), [note, setNote] = useState("");
  const to = vendors.find((x) => x.id === v) ?? vendors[0], l = items.filter((i) => !off.includes(i.id));
  const text = `Hello ${to.name}, please send these items to ${place}:\n\n${l.map((i, n) => `${n + 1}. ${i.name}: ${i.qty}`).join("\n")}${note.trim() ? `\n\n${note.trim()}` : ""}`;
  return <div className="stack"><label>Vendor<select value={to.id} onChange={(e) => setV(e.target.value)}>{vendors.map((x) => <option key={x.id} value={x.id}>{x.name}{x.supplies ? ` (${x.supplies})` : ""}</option>)}</select></label>
    <fieldset className="pick"><legend>Items to send ({l.length} of {items.length})</legend>{items.map((i) => <label key={i.id}><input type="checkbox" checked={!off.includes(i.id)} onChange={() => setOff((o) => (o.includes(i.id) ? o.filter((x) => x !== i.id) : [...o, i.id]))} />{i.name}, {i.qty}</label>)}</fieldset>
    <button type="button" className="btn quiet" onClick={() => setOff(off.length < items.length ? items.map((i) => i.id) : [])}>{off.length < items.length ? "Untick all" : "Tick all"}</button>
    <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Please deliver before 8 am" /></label>
    {l.length ? <a className="btn" target="_blank" rel="noreferrer" href={whatsapp(to.phone, text)}>Send to {to.name} on WhatsApp</a> : <p className="note">Tick at least one item.</p>}<p className="hint">WhatsApp opens with the list written. Press send there.</p></div>;
}
