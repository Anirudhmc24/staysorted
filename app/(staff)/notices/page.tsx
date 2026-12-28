import { Head } from "@/components/head"; import Link from "@/components/link";
import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { niceDate, shortDate, today } from "@/lib/calc";
import { decideNotice } from "@/app/actions/staff";
import { Form } from "@/components/client";
import { Status } from "@/components/bits";
export default async function Notices() {
  const { me, ids, props } = await scope(), ns = await as({ staff: me.id }, (q) => q(`select n.*, g.name, r.name room, b.label bed from app.notices n join app.guests g on g.id=n.guest_id join app.beds b on b.id=g.bed_id join app.rooms r on r.id=b.room_id where n.property_id=any($1::uuid[]) order by n.created_at desc limit 100`, [ids]));
  const p = ns.filter((n) => n.status === "pending"), rest = ns.filter((n) => n.status !== "pending"), pg = (n: any) => props.find((x) => x.id === n.property_id);
  return <><Head n="Notice" title="Notice to vacate" sub={p.length ? `${p.length} waiting for your answer` : "No new notices"} /><section className="panel stack tight"><h2>Waiting for you</h2>{!p.length ? <p className="muted">No new notices. To enter one for a guest, set a leaving date on their page.</p> : <ul className="list">{p.map((n) => <li key={n.id} className="stack tight"><div className="leave"><span className="cal"><small>{shortDate(n.leaving_on).split(" ")[1]}</small><b>{+n.leaving_on.slice(8)}</b></span><h3><Link href={`/guests/${n.guest_id}`}>{n.name}</Link>, room {n.room}, bed {n.bed}</h3></div><p>Wants to leave on <b>{niceDate(n.leaving_on)}</b>. Sent {niceDate(today(new Date(n.created_at)))}.{ids.length > 1 ? ` ${pg(n)?.name}.` : ""}{n.reason ? ` Reason: ${n.reason}` : ""}</p>{n.short_by_days ? <p className="note">{n.short_by_days} days short of your {pg(n)?.notice_days}-day notice period.</p> : null}
      <div className="row"><Form className="stack tight" action={decideNotice} submit="Confirm notice" hidden={{ notice_id: n.id, decision: "confirm" }} /><Form className="stack tight" action={decideNotice} submit="Decline" tone="quiet" hidden={{ notice_id: n.id, decision: "decline" }} /></div></li>)}</ul>}</section>
    {rest.length ? <section className="panel stack tight"><h2>Earlier</h2><ul className="list">{rest.map((n) => <li key={n.id} className="row spread"><span><Link href={`/guests/${n.guest_id}`}>{n.name}</Link>, room {n.room}. Leaving {niceDate(n.leaving_on)}</span><Status s={n.status} /></li>)}</ul></section> : null}</>;
}
