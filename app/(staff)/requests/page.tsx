import Link from "@/components/link";
import { scope } from "@/lib/auth";
import { as, DEPARTMENTS } from "@/lib/db";
import { addRequest, updateRequest } from "@/app/actions/staff";
import { Form } from "@/components/client";
import { Status } from "@/components/bits";
const when = (d: Date) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const CATS = ["Food", "Room cleaning", "Maintenance", "Other"];
export default async function Requests({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { me, ids, props } = await scope(), type = (await searchParams).type ?? "";
  const [rs, ws, rooms] = await as({ staff: me.id }, async (q) => [await q(`select x.*, r.name room, g.name guest, w.name done_name from app.requests x join app.rooms r on r.id=x.room_id left join app.guests g on g.id=x.guest_id left join app.workers w on w.id=x.done_by
    where x.property_id=any($1::uuid[]) and (x.status in ('new','in progress') or x.created_at > now()-interval '7 days') order by x.created_at desc limit 300`, [ids]), await q("select * from app.workers where active and property_id=any($1::uuid[]) order by name", [ids]), await q("select r.*, p.name property from app.rooms r join app.properties p on p.id=r.property_id where r.active and r.property_id=any($1::uuid[]) order by p.name, length(r.name), r.name", [ids])]);
  const open = rs.filter((r) => ["new", "in progress"].includes(r.status)), shown = rs.filter((r) => !type || r.category === type), many = ids.length > 1;
  const item = (r: any) => <li key={r.id} className="stack tight"><div className="row spread"><h3>Room {r.room}: {r.category}</h3><Status s={r.status} /></div>{r.details ? <p>{r.details}</p> : null}<p className="muted">{r.guest ?? "Added by staff"}, {when(r.created_at)}{many ? `, ${props.find((p) => p.id === r.property_id)?.name}` : ""}{r.done_at ? `. Done ${when(r.done_at)}${r.done_name ? ` by ${r.done_name}` : ""}` : ""}</p>
    {["new", "in progress"].includes(r.status) ? <details><summary>Assign or update</summary><Form className="row" action={updateRequest} submit="Update" tone="quiet" hidden={{ request_id: r.id }}><label>Assign to<select name="assign" defaultValue={r.worker_id ?? r.department}><optgroup label="Department">{DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</optgroup><optgroup label="Worker">{ws.filter((w) => w.property_id === r.property_id).map((w) => <option key={w.id} value={w.id}>{w.name} ({w.department})</option>)}</optgroup></select></label>
      <label>Status<select name="status" defaultValue={r.status}><option value="new">New</option><option value="in progress">In progress</option><option value="done">Done</option><option value="cancelled">Cancelled</option></select></label></Form></details> : null}</li>;
  const o = shown.filter((r) => open.includes(r)), c = shown.filter((r) => !open.includes(r));
  return <><h1>Requests</h1><nav className="chips" aria-label="Filter by type">{["", ...CATS].map((x) => <Link key={x} href={x ? `/requests?type=${encodeURIComponent(x)}` : "/requests"} aria-current={type === x ? "true" : undefined}>{x || "All"} {open.filter((r) => !x || r.category === x).length}</Link>)}</nav>
    <div className="cols"><section className="panel stack tight"><h2>Open</h2>{o.length ? <ul className="list">{o.map(item)}</ul> : <p className="muted">Nothing is waiting.</p>}</section>
      <div className="stack wide"><section className="panel stack tight"><h2>Add a request</h2><p className="muted">For guests who ask at the desk or by phone.</p>{rooms.length ? <Form action={addRequest} submit="Add request" reset><label>Room<select name="room_id">{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}{many ? ` (${r.property})` : ""}</option>)}</select></label><label>Type<select name="category">{CATS.map((x) => <option key={x}>{x}</option>)}</select></label><label>Department<select name="department">{DEPARTMENTS.map((x) => <option key={x}>{x}</option>)}</select></label><label>Details<textarea name="details" required maxLength={500} /></label></Form> : <p>Add rooms in Setup first.</p>}</section>
        <section className="panel stack tight"><h2>Finished in the last 7 days</h2>{c.length ? <ul className="list">{c.map(item)}</ul> : <p className="muted">Nothing yet.</p>}</section></div></div></>;
}
