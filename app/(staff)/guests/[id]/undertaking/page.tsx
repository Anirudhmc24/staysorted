import { notFound } from "next/navigation"; import Link from "@/components/link"; import { requireStaff } from "@/lib/auth"; import { as } from "@/lib/db"; import { Print } from "@/components/client"; import { Paper } from "@/components/undertaking";
export default async function Signed({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff(), { id } = await params; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [[g], l] = await as({ staff: me.id }, async (q) => [await q("select id,name from app.guests where id=$1", [id]), await q("select s.*, u.version, u.rules, u.declaration, u.notice_text, u.published_at from app.undertaking_signatures s join app.undertakings u on u.id=s.undertaking_id where s.guest_id=$1 order by s.signed_at desc", [id])]); if (!g) notFound();
  return <><div className="row spread noprint"><h1>Signed undertaking</h1>{l.length ? <Print label="Print or save as PDF" /> : null}</div><p className="noprint"><Link href={`/guests/${id}`}>Back to {g.name}</Link></p>{l.length ? l.map((s) => <Paper key={s.id} u={s} who={s.details} s={s} />) : <p className="panel">{g.name} has not signed an undertaking.</p>}</>;
}
