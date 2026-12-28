import { niceDate, rupees, whatsapp } from "@/lib/calc"; import { Icon } from "@/components/icons";
export function Status({ s }: { s: string }) { return <span className={`tag ${s}`}>{s[0].toUpperCase() + s.slice(1)}</span>; }
export function Reminder({ g, a, link, short }: { g: any; a: any; link: string; short?: boolean }) {
  const text = `Hi ${g.name.split(" ")[0]}, a reminder from ${g.property}: ${rupees(a.balance)} ${a.overdue ? `has been due since ${niceDate(a.since)}` : `is due on ${niceDate(a.next)}`} for room ${g.room}.${g.link_active ? ` You can pay by UPI or debit card here: ${link}` : " Please pay at the desk."}`;
  return <a className="btn quiet" target="_blank" rel="noreferrer" href={whatsapp(g.phone, text)} aria-label={`Remind ${g.name} on WhatsApp`}><Icon n="Chat" />{short ? "Remind" : "Remind on WhatsApp"}</a>;
}
export function Avatar({ name, lg }: { name: string; lg?: boolean }) { const w = name.trim().split(/\s+/), i = [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 6; return <span className={`ava a${i} ${lg ? "lg" : ""}`} aria-hidden>{(w[0][0] + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase()}</span>; }
export function Reach({ phone, name }: { phone: string; name: string }) { return <span style={{ display: "flex", gap: 8 }}><a className="ic" href={`tel:${phone}`} aria-label={`Call ${name}`}><Icon n="Call" /></a><a className="ic wa" href={whatsapp(phone, "")} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`}><Icon n="Chat" /></a></span>; }
