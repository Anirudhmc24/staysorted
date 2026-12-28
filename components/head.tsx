import { Icon } from "@/components/icons";
/** The top of every staff page: what it is, one live fact, and the main thing to do there. */
export function Head({ n, title, sub, children }: { n: string; title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return <header className="head"><svg className="sky" viewBox="0 0 390 70" preserveAspectRatio="xMaxYMax slice" aria-hidden><path d="M0 70V44h30V30h34v14h26V22h30v26h40V36h34v12h30V18h40v26h26V32h34v16h26V26h32v18h8v26z" /></svg>
    <span className="tile"><Icon n={n} /></span><div className="t"><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>{children ? <div className="act">{children}</div> : null}</header>;
}
