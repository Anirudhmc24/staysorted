import Link from "@/components/link";
import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { monthName, monthOf, niceDate, rupees, today, worst, type PayStatus } from "@/lib/calc";
import { dues } from "@/lib/dues";
import { recordCash } from "@/app/actions/staff";
import { Form } from "@/components/client";
import { Avatar, Reminder, Status } from "@/components/bits";
const FILTERS = ["all", "overdue", "soon", "paid"] as const;
const fits = (x: { a: { status: string; balance: number; overdue: number } }, f: string) => f === "all" || (f === "overdue" ? x.a.overdue > 0 : f === "soon" ? x.a.balance > 0 && !x.a.overdue : x.a.balance === 0);
export default async function Payments({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { me, props, ids } = await scope(), on = today(), month = monthOf(on), show = (await searchParams).show ?? "all";
  const d = await as({ staff: me.id }, (q) => dues(q, ids)), all = d.all;
  const here = all.filter((x) => !x.g.left_on), gone = all.filter((x) => x.g.left_on && x.a.balance), sum = (l: typeof all, k: "balance" | "overdue") => l.reduce((n, x) => n + x.a[k], 0);
  const got = d.pays.filter((p) => p.paid_on.startsWith(month)), cash = got.filter((p) => p.method === "cash").reduce((n, p) => n + p.amount_paise, 0), online = got.filter((p) => p.method !== "cash").reduce((n, p) => n + p.amount_paise, 0);
  const list = here.filter((x) => fits(x, show)), rooms = [...new Set(list.map((x) => x.g.room_id))];
  return <><h1>Payments</h1>{(() => { const late = sum(here, "overdue"), soon = sum(here, "balance") - late, all = cash + online + late + soon || 1, w = (n: number) => ({ width: `${(n / all) * 100}%` }); return <section className="purse num"><div><div className="big">{rupees(cash + online)}</div><p>received in {monthName(month)}</p></div><div className="bar" aria-hidden><i style={w(cash + online)} />{soon ? <i className="soon" style={w(soon)} /> : null}{late ? <i className="late" style={w(late)} /> : null}</div><dl><div><dt className="late">Overdue</dt><dd>{rupees(late)}</dd></div><div><dt className="soon">Due soon</dt><dd>{rupees(soon)}</dd></div><div><dt>Cash</dt><dd>{rupees(cash)}</dd></div><div><dt>Online</dt><dd>{rupees(online)}</dd></div></dl></section>; })()}
    <nav className="chips" aria-label="Filter by status">{FILTERS.map((f) => <Link key={f} href={f === "all" ? "/payments" : `/payments?show=${encodeURIComponent(f)}`} aria-current={show === f ? "true" : undefined}>{f === "soon" ? "Due soon" : f[0].toUpperCase() + f.slice(1)} {f === "all" ? here.length : here.filter((x) => fits(x, f)).length}</Link>)}</nav>
    {props.filter((p) => ids.includes(p.id) && list.some((x) => x.g.property_id === p.id)).map((p) => <section key={p.id} className="stack tight">{ids.length > 1 ? <h2>{p.name}</h2> : null}<div className="panel">{rooms.map((r) => { const l = list.filter((x) => x.g.room_id === r); if (l[0].g.property_id !== p.id) return null; const s = worst(here.filter((x) => x.g.room_id === r).map((x) => x.a.status as PayStatus));
      return <div className="payroom" key={r}><div><b>Room {l[0].g.room}</b><Status s={s} /></div><div>{l.map(({ g, a, link }) => <div className="payguest" key={g.id}><div className="who"><Avatar name={g.name} /><div><Link href={`/guests/${g.id}`}>{g.name}</Link><span className="muted">, bed {g.bed}</span><div className="num">{a.balance ? <><b>{rupees(a.balance)}</b> {a.overdue ? `since ${niceDate(a.since!)}` : `${a.status === "part paid" ? "left to pay by" : "due"} ${niceDate(a.next!)}`}</> : <span className="muted">Paid{a.advance ? `, ${rupees(a.advance)} in advance` : ""}</span>}</div></div></div>
        {a.balance ? <Reminder g={g} a={a} link={link} /> : null}{a.balance ? <details><summary>Record cash</summary><Form className="row" action={recordCash} submit="Record cash" hidden={{ guest_id: g.id, paid_on: on }}><label>Amount received today (₹)<input name="amount" inputMode="decimal" defaultValue={a.balance / 100} required /></label></Form></details> : null}</div>)}</div></div>; })}</div></section>)}
    {!list.length ? <p className="panel">{here.length ? "No guests have this status." : "No guests yet. Admit a guest to start tracking rent."}</p> : null}
    {gone.length ? <section className="panel stack tight"><h2>Left with dues</h2><ul className="list">{gone.map(({ g, a }) => <li key={g.id}><Link href={`/guests/${g.id}`}>{g.name}</Link>, {rupees(a.balance)}. Left {niceDate(g.left_on)}</li>)}</ul></section> : null}</>;
}
