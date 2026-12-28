import Link from "next/link";
import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { bedState, sharingName, shortDate, niceDate, today } from "@/lib/calc";
export default async function Beds() {
  const { me, props, ids, current } = await scope();
  const beds = await as({ staff: me.id }, (q) => q(`select b.id, b.label, b.property_id, r.id room_id, r.name room, r.floor, r.sharing, g.id guest_id, g.name guest, g.expected_vacate_on, exists (select 1 from app.invites i where i.bed_id=b.id and i.used_at is null and i.cancelled_at is null and i.expires_on>=app.today()) invited
    from app.beds b join app.rooms r on r.id=b.room_id left join app.guests g on g.bed_id=b.id and g.left_on is null where b.active and b.property_id=any($1::uuid[]) order by r.floor desc, length(r.name), r.name, b.label`, [ids]));
  const kinds = [...new Set(beds.map((b) => b.sharing as number))].sort((a, b) => a - b), n = (l: any[], s: string) => l.filter((b) => bedState(b) === s).length;
  const leaving = beds.filter((b) => bedState(b) === "leaving").sort((a, b) => a.expected_vacate_on.localeCompare(b.expected_vacate_on));
  const soon = (l: any[]) => l.filter((b) => bedState(b) === "leaving").map((b) => b.expected_vacate_on).sort()[0];
  const shown = props.filter((p) => ids.includes(p.id));
  return <><div className="row spread"><h1>{n(beds, "vacant")} of {beds.length} beds vacant</h1><Link className="btn" href="/admission">Add guests</Link></div>
    <div className="cols"><div className="stack wide">
      <div className="key"><span><i className="vacant" />Vacant, tap to admit</span><span><i className="leaving" />Vacating on the date shown</span><span><i />Occupied</span></div>
      {shown.map((p) => { const mine = beds.filter((b) => b.property_id === p.id), floors = [...new Set(mine.map((b) => b.floor as number))];
        return <section key={p.id} className="stack tight"><h2>{p.name}</h2>{!mine.length ? <p className="panel">No rooms yet. <Link href="/setup">Add rooms in Setup</Link>.</p> : <div className="building">{floors.map((f) => <div className="floor" key={f}><h3>{f ? `Floor ${f}` : "Ground"}</h3><div className="rooms">
          {[...new Set(mine.filter((b) => b.floor === f).map((b) => b.room_id))].map((r) => { const bs = mine.filter((b) => b.room_id === r); return <div className="room" key={r}><b>{bs[0].room}</b><span>{sharingName(bs[0].sharing)}</span><div className="beds">
            {bs.map((b) => { const s = bedState(b), label = `Room ${b.room} bed ${b.label}, ${s === "vacant" ? "vacant" : s === "leaving" ? `${b.guest}, vacating ${niceDate(b.expected_vacate_on)}` : b.guest}`;
              return <Link key={b.id} className={`bed ${s}`} aria-label={label} title={label} href={s === "vacant" ? `/admission?bed=${b.id}` : `/guests/${b.guest_id}`}>{s === "vacant" ? b.invited ? "Link sent" : `Bed ${b.label}` : s === "leaving" ? shortDate(b.expected_vacate_on) : b.guest.split(" ")[0]}</Link>; })}</div></div>; })}</div></div>)}</div>}</section>; })}
    </div><div className="stack wide">
      <section className="panel stack tight"><h2>By sharing type</h2>{!current && shown.length > 1 ? <p className="muted">All PGs together</p> : null}<div className="scroll types"><table><thead><tr><th>Type</th><th className="r">Vacant</th><th className="r">Vacating</th><th className="r">Occupied</th></tr></thead><tbody>
        {kinds.map((k) => { const l = beds.filter((b) => b.sharing === k); return <tr key={k} className="num"><td>{sharingName(k)}{soon(l) ? <span className="hint">Next free {shortDate(soon(l))}</span> : null}</td><td className="r"><b>{n(l, "vacant")}</b></td><td className="r">{n(l, "leaving")}</td><td className="r">{n(l, "occupied")}</td></tr>; })}</tbody></table></div></section>
      <section className="panel stack tight"><h2>Vacating soon</h2>{leaving.length ? <ul className="list">{leaving.map((b) => <li key={b.id}><Link href={`/guests/${b.guest_id}`}>{b.guest}</Link><div>Room {b.room}, bed {b.label}{shown.length > 1 ? `, ${props.find((p) => p.id === b.property_id)?.name}` : ""}</div><div className={b.expected_vacate_on < today() ? "tag overdue" : "muted"}>{b.expected_vacate_on < today() ? "Was due to leave " : "Leaves "}{niceDate(b.expected_vacate_on)}</div></li>)}</ul> : <p className="muted">No one has a confirmed leaving date.</p>}</section>
    </div></div></>;
}
