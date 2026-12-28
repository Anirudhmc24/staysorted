import { niceDate, rupees } from "@/lib/calc";
export const STARTER = { declaration: "I have read and understood this undertaking. I agree to follow it for as long as I stay here, and I sign it of my own free will.",
  rules: `I will pay the rent on or before my rent date each month.
I will be back before the gate closes, or tell the manager in advance.
Visitors may meet me in the common area only.
I will not smoke, drink alcohol or use drugs inside the building.
I will keep my room, the washrooms and the common areas clean.
I will switch off lights, fans and geysers when I leave the room.
I will pay for any damage I cause to the building or furniture.` };
export const signedOn = (t: string | Date) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
type U = { version?: number; rules: string; declaration: string; notice_text: string; published_at?: string };
type Who = { name?: string; room?: string; bed?: string; pg: string; business: string; rent?: number; deposit?: number; joined?: string | null };
/** The undertaking exactly as a guest reads and signs it. */
export function Paper({ u, who, s }: { u: U; who: Who; s?: { signature: string; signed_at: string; voided_at?: string | null; void_reason?: string | null } }) {
  return <article className={`paper ${s?.voided_at ? "void" : ""}`}><header><h2>Undertaking</h2><p>{who.pg}{who.business !== who.pg ? `, ${who.business}` : ""}</p><p className="hint">{u.version ? `Version ${u.version}, published ${niceDate(new Date(u.published_at!).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }))}` : "Draft"}</p></header>
    {s?.voided_at ? <p className="voided">NULL AND VOID<span>{s.void_reason} on {signedOn(s.voided_at)}</span></p> : null}
    <p>I, <b>{who.name || "the guest named on this form"}</b>, {who.room ? <>am staying in room <b>{who.room}</b>, bed <b>{who.bed}</b>{who.joined ? <>, from <b>{niceDate(who.joined)}</b></> : null}{who.rent ? <>, at a rent of <b>{rupees(who.rent)}</b> a month{who.deposit ? <> with a deposit of <b>{rupees(who.deposit)}</b></> : null}</> : null}. </> : null}I agree to these rules and regulations:</p>
    <ol>{u.rules.split("\n").map((x) => x.trim()).filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ol>
    <p className="notice"><strong>{u.notice_text}</strong></p><p className="rules">{u.declaration}</p>
    {s ? <footer><svg viewBox="0 0 600 220" role="img" aria-label={`Signature of ${who.name}`}><path d={s.signature} className="ink" /></svg><p><b>{who.name}</b><br />Signed in the app on {signedOn(s.signed_at)}</p></footer> : null}</article>;
}
