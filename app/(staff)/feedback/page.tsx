import { Head } from "@/components/head"; import QR from "qrcode";
import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { niceDate } from "@/lib/calc";
import { siteUrl } from "@/lib/site";
import { setFeedback } from "@/app/actions/staff";
import { Copy, Form, Print } from "@/components/client";
import { Icon } from "@/components/icons"; import { Status } from "@/components/bits";
export default async function Feedback() {
  const { me, ids, props } = await scope(), base = await siteUrl(), fs = await as({ staff: me.id }, (q) => q("select * from app.feedback where property_id=any($1::uuid[]) order by created_on desc, id limit 200", [ids]));
  const shown = await Promise.all(props.filter((p) => ids.includes(p.id)).map(async (p) => ({ ...p, url: `${base}/feedback/${p.feedback_code}`, qr: await QR.toDataURL(`${base}/feedback/${p.feedback_code}`, { margin: 1, width: 360 }) })));
  return <><Head n="Feedback" title="Complaints and reviews" sub="Anonymous. Nobody can see who sent them." /><div className="cols"><section className="panel stack tight noprint"><h2>Received</h2>{!fs.length ? <p>Nothing yet. Put up the QR code so guests can find the page.</p> : <ul className="list">{fs.map((f) => <li key={f.id} className="stack tight"><div className="row spread"><div className="who"><span className={`tile ${f.kind === "review" ? "c-Star" : "c-Repair"}`}><Icon n={f.kind === "review" ? "Star" : "Feedback"} /></span><div><h3>{f.kind === "review" ? "Review" : "Complaint"}: {f.topic}</h3>{f.kind === "review" ? <span className="stars" role="img" aria-label={`${f.rating} out of 5`}>{"★".repeat(f.rating)}<i>{"★".repeat(5 - f.rating)}</i></span> : null}</div></div><Status s={f.status} /></div><p style={{ whiteSpace: "pre-line" }}>{f.message}</p><p className="muted">{niceDate(f.created_on)}{ids.length > 1 ? `, ${props.find((p) => p.id === f.property_id)?.name}` : ""}</p>
      <Form className="row" action={setFeedback} submit="Save status" tone="quiet" hidden={{ feedback_id: f.id }}><select name="status" defaultValue={f.status} aria-label="Status" style={{ width: "auto" }}><option value="new">New</option><option value="looking into it">Looking into it</option><option value="resolved">Resolved</option></select></Form></li>)}</ul>}</section>
    <div className="stack">{shown.map((p) => <section key={p.id} className="panel stack tight"><h2>{p.name}</h2><p>Scan to send an anonymous complaint or review.</p><img className="qr" src={p.qr} alt={`QR code for ${p.name} feedback`} /><div className="row noprint"><Print label="Print" /><Copy text={p.url} label="Copy link" /></div></section>)}</div></div></>;
}
