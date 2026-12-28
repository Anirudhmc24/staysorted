import { niceDate, rupees, whatsapp } from "@/lib/calc";
export function Status({ s }: { s: string }) { return <span className={`tag ${s}`}>{s[0].toUpperCase() + s.slice(1)}</span>; }
export function Reminder({ g, a, link }: { g: any; a: any; link: string }) {
  const text = `Hi ${g.name.split(" ")[0]}, a reminder from ${g.property}: ${rupees(a.balance)} ${a.overdue ? `has been due since ${niceDate(a.since)}` : `is due on ${niceDate(a.next)}`} for room ${g.room}.${g.link_active ? ` You can pay by UPI or debit card here: ${link}` : " Please pay at the desk."}`;
  return <a className="btn quiet" target="_blank" rel="noreferrer" href={whatsapp(g.phone, text)}>Remind on WhatsApp</a>;
}
