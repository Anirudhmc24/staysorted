import { scope } from "@/lib/auth";
import { as } from "@/lib/db";
import { niceDate } from "@/lib/calc";
import { saveRules } from "@/app/actions/staff";
import { Form } from "@/components/client";
export default async function Rules() {
  const { me, ids, props } = await scope(), gs = await as({ staff: me.id }, (q) => q("select property_id, rules_accepted_on from app.guests where left_on is null and property_id=any($1::uuid[])", [ids]));
  return <><h1>Rules and regulations</h1>{props.filter((p) => ids.includes(p.id)).map((p) => { const l = gs.filter((g) => g.property_id === p.id), ok = l.filter((g) => g.rules_accepted_on && (!p.rules_updated_on || g.rules_accepted_on >= p.rules_updated_on)).length; return <section key={p.id} className="panel stack"><div><h2>{p.name}</h2><p className="muted">{p.rules_updated_on ? `Updated ${niceDate(p.rules_updated_on)}. ${ok} of ${l.length} guests have accepted.` : "No rules yet."}</p></div><Form action={saveRules} submit="Save rules" hidden={{ property_id: p.id }}><label>Rules, one on each line<textarea name="rules" rows={9} defaultValue={p.rules} required /></label></Form></section>; })}</>;
}
