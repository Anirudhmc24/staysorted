import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { choosePg, logout } from "@/app/actions/staff";
import { Nav, PgPicker } from "@/components/client";
import Link from "@/components/link";
export default async function Staff({ children }: { children: React.ReactNode }) {
  const { me, props, current, ids } = await scope();
  const [c] = await as({ staff: me.id }, (q) => q(`select (select count(*)::int from app.requests where property_id=any($1::uuid[]) and status='new') r,
    (select count(*)::int from app.notices where property_id=any($1::uuid[]) and status='pending') n, (select count(*)::int from app.feedback where property_id=any($1::uuid[]) and status='new') f`, [ids]));
  return <div className="frame"><aside className="side"><div className="brand"><span>{me.logo ? <img src={me.logo} alt="" /> : null}{me.business}</span>{props.length > 1 ? <PgPicker key={current?.id ?? "all"} props={props.map((p) => ({ id: p.id, name: p.name }))} current={current?.id ?? ""} action={choosePg} /> : null}</div>
    <Nav items={[{ href: "/today", label: "Today" }, { href: "/beds", label: "Beds" }, { href: "/payments", label: "Payments" }, { href: "/kitchen", label: "Kitchen" }, { href: "/requests", label: "Requests", count: c.r }, { href: "/stock", label: "Stock" }, { href: "/contacts", label: "Contacts" }, { href: "/admission", label: "Add guests" }, { href: "/notices", label: "Notice", count: c.n }, { href: "/feedback", label: "Feedback", count: c.f }, { href: "/rules", label: "Rules" }, { href: "/setup", label: "Setup" }]}>{me.name}<form action={logout}><button>Sign out</button></form></Nav></aside>
    <main className="main stack wide">
      {!props.length ? <div className="panel stack"><h1>Add your first PG</h1><p>{me.role === "owner" ? "Start with its name, notice period and cooking times. Then add rooms." : "Ask the owner to give you access to a PG."}</p>{me.role === "owner" ? <div className="tosetup"><Link className="btn" href="/setup">Add a PG</Link></div> : null}</div> : null}{children}</main></div>;
}
