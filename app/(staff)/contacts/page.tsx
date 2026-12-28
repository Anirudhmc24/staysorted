import Link from "next/link";
import { scope } from "@/lib/auth";
import { as, DEPARTMENTS } from "@/lib/db";
import { phoneLabel, whatsapp } from "@/lib/calc";
const Tel = ({ p }: { p: string }) => <span style={{ whiteSpace: "nowrap" }}><a href={`tel:${p}`}>{phoneLabel(p)}</a> <a href={whatsapp(p, "")} target="_blank" rel="noreferrer">WhatsApp</a></span>;
export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { me, props, ids } = await scope(), find = ((await searchParams).q ?? "").trim().slice(0, 60);
  const [guests, workers] = await as({ staff: me.id }, async (q) => [await q(`select g.*, r.name room, b.label bed from app.guests g join app.beds b on b.id=g.bed_id join app.rooms r on r.id=b.room_id where g.left_on is null and g.property_id=any($1::uuid[])
    and ($2='' or strpos(lower(g.name),lower($2))>0 or strpos(lower(r.name),lower($2))>0 or strpos(g.phone,replace($2,' ',''))>0) order by r.floor,length(r.name),r.name,b.label`, [ids, find]), await q("select * from app.workers where active and property_id=any($1::uuid[]) and ($2='' or strpos(lower(name||' '||department),lower($2))>0) order by name", [ids, find])]);
  return <><h1>Contacts</h1><form className="row"><label style={{ flex: "1 1 240px", maxWidth: 420 }}>Find by name, room or number<input name="q" type="search" defaultValue={find} /></label><button className="btn quiet" style={{ alignSelf: "end" }}>Find</button></form>
    {props.filter((p) => ids.includes(p.id)).map((p) => { const gs = guests.filter((g) => g.property_id === p.id), ws = workers.filter((w) => w.property_id === p.id); return <section key={p.id} className="stack">{ids.length > 1 ? <h2>{p.name}</h2> : null}<div className="cols">
      <div className="panel stack tight"><h3>Guests</h3>{!gs.length ? <p className="muted">{find ? "No guests match." : "No guests yet."}</p> : <ul className="list">{gs.map((g) => <li key={g.id} className="fields" style={{ gap: "4px 16px" }}><div><b>Room {g.room}</b>, bed {g.bed}<br /><Link href={`/guests/${g.id}`}>{g.name}</Link><br /><Tel p={g.phone} /></div><div><span className="muted">{g.secondary_relation || "Second contact"}</span><br />{g.secondary_name}<br /><Tel p={g.secondary_phone} /></div></li>)}</ul>}</div>
      <div className="panel stack"><h3>Workers</h3>{!ws.length ? <p className="muted">{find ? "No workers match." : "Add workers in Setup."}</p> : DEPARTMENTS.filter((d) => ws.some((w) => w.department === d)).map((d) => <div key={d}><b>{d}</b><ul className="list">{ws.filter((w) => w.department === d).map((w) => <li key={w.id} style={{ padding: "6px 0" }}>{w.name}<br /><Tel p={w.phone} /></li>)}</ul></div>)}</div></div></section>; })}</>;
}
