"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "@/components/link";
import type { Result } from "@/lib/input";
import { Icon } from "@/components/icons";

type Action = (f: FormData) => Promise<Result | void>;
/** Keeps what was typed if there is an error, and shows the outcome next to the button. */
export function Form({ action, submit, children, className = "stack", tone = "", ask, reset, hidden }: { action: Action; submit: string; children?: React.ReactNode; className?: string; tone?: string; ask?: string; reset?: boolean; hidden?: Record<string, string> }) {
  const [res, setRes] = useState<Result | null>(null), [busy, go] = useTransition();
  return <form className={className} onSubmit={(e) => {
    e.preventDefault(); const form = e.currentTarget; if (ask && !confirm(ask)) return;
    const f = new FormData(form); setRes(null);
    go(async () => { try { const r = await action(f); setRes(r ?? null); if (r?.ok && reset) form.reset(); } catch (x: any) { if (String(x?.digest ?? "").startsWith("NEXT_")) throw x; setRes({ error: "No connection. Check your internet and try again." }); } });
  }}>
    {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    {children}
    <button className={`btn ${tone}`} disabled={busy}>{busy ? "Please wait" : submit}</button>
    <div role="status" style={{ display: res?.error || res?.ok ? undefined : "none" }}>{res?.error ? <p className="msg error">{res.error}</p> : res?.ok ? <p className="msg ok">{res.ok}</p> : null}</div>
  </form>;
}
export function Nav({ items, children }: { items: { href: string; label: string; count?: number }[]; children: React.ReactNode }) {
  const path = usePathname(), [open, setOpen] = useState(false), more = items.slice(4), hidden = more.reduce((n, i) => n + (i.count ?? 0), 0);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [open]);
  const link = (i: (typeof items)[number]) => <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? "page" : undefined} onClick={() => setOpen(false)}><Icon n={i.label} /><span>{i.label}</span>{i.count ? <span className="count">{i.count}</span> : null}</Link>;
  return <><nav className="nav" aria-label="Main">{items.slice(0, 4).map(link)}<button type="button" className={`morebtn ${more.some((i) => path.startsWith(i.href)) ? "here" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon n={open ? "Close" : "More"} /><span>{open ? "Close" : "More"}</span>{hidden && !open ? <span className="count">{hidden}</span> : null}</button></nav>
    <div className={`sheet ${open ? "open" : ""}`}><div className="shade" onClick={() => setOpen(false)} /><nav className="sheetnav" aria-label="More">{more.map(link)}<div className="foot">{children}</div></nav></div></>;
}
/** On a phone, shows one day at a time. On a wide screen, shows the whole week. */
export function Days({ days, start = 0, children }: { days: { short: string; date: string; mark?: boolean }[]; start?: number; children: React.ReactNode[] }) {
  const [on, set] = useState(start);
  return <div className="days"><div className="daybar" role="group" aria-label="Day">{days.map((d, i) => <button key={i} type="button" aria-pressed={i === on} onClick={() => set(i)}>{d.short}<b>{d.date}</b>{d.mark ? <i aria-label="needs attention" /> : null}</button>)}</div>{children.map((c, i) => <div key={i} className={`dayslot ${i === on ? "on" : ""}`}>{c}</div>)}</div>;
}
export function PgPicker({ props, current, action }: { props: { id: string; name: string }[]; current: string; action: (f: FormData) => Promise<void> }) {
  const [busy, go] = useTransition();
  return <label className="picker"><span>PG</span><select aria-label="PG" defaultValue={current} disabled={busy} onChange={(e) => { const f = new FormData(); f.set("pg", e.target.value); go(() => action(f)); }}><option value="">All PGs</option>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>;
}
export function Copy({ text, label }: { text: string; label: string }) {
  const [done, set] = useState(false);
  return <button type="button" className="btn quiet" onClick={async () => { try { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 2000); } catch { prompt("Copy this:", text); } }}>{done ? "Copied" : label}</button>;
}
export function Print({ label }: { label: string }) { return <button type="button" className="btn quiet noprint" onClick={() => print()}>{label}</button>; }
export function Install() {
  useEffect(() => { if ("serviceWorker" in navigator && isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const keep = (e: Event) => { e.preventDefault(); (window as any).__install = e; dispatchEvent(new Event("can-install")); }; addEventListener("beforeinstallprompt", keep); return () => removeEventListener("beforeinstallprompt", keep); }, []);
  return null;
}
/** Offers to put the app on the phone's home screen. Hidden once it is there. */
export function InstallCard() {
  const [how, setHow] = useState<"" | "button" | "ios" | "menu">("");
  useEffect(() => { let hidden = false; try { hidden = localStorage.getItem("no-install") === "1"; } catch {}
    if (hidden || matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone) return;
    const ios = /iPhone|iPad/.test(navigator.userAgent), pick = () => setHow((window as any).__install ? "button" : ios ? "ios" : /Android/.test(navigator.userAgent) ? "menu" : ""); pick(); addEventListener("can-install", pick); return () => removeEventListener("can-install", pick); }, []);
  if (!how) return null;
  return <section className="install"><div><b>Keep this on your home screen</b><p>{how === "ios" ? "Tap the Share button, then Add to Home Screen." : how === "menu" ? "Open the browser menu, then tap Add to Home screen." : "It opens like any other app."}</p></div><div className="row">{how === "button" ? <button className="btn" onClick={async () => { const e = (window as any).__install; e.prompt(); const r = await e.userChoice; if (r.outcome === "accepted") setHow(""); }}>Add</button> : null}<button className="btn quiet" onClick={() => { try { localStorage.setItem("no-install", "1"); } catch {} setHow(""); }}>Not now</button></div></section>;
}
declare global { interface Window { Razorpay?: any } }
export function Pay({ token, balance, begin, confirm: done, demo }: { token: string; balance: number; begin: Action; confirm: Action; demo: Action }) {
  const [amt, setAmt] = useState(String(balance / 100)), [res, setRes] = useState<Result | null>(null), [test, setTest] = useState<any>(null), [busy, setBusy] = useState(false);
  const router = useRouter(), dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => setAmt(String(balance / 100)), [balance]);
  useEffect(() => { if (test) dlg.current?.showModal(); else dlg.current?.close(); }, [test]);
  const fd = (o: Record<string, string>) => { const f = new FormData(); f.set("token", token); for (const k in o) f.set(k, o[k]); return f; };
  const finish = async (p: Promise<Result | void>) => { setBusy(true); try { setRes((await p) ?? null); router.refresh(); } catch { setRes({ error: "The connection dropped. If money left your account, wait a few minutes and refresh this page before paying again." }); } setBusy(false); };
  async function start(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setRes(null);
    try {
      const r = await begin(fd({ amount: amt })); if (!r || r.error) { setRes(r ?? { error: "Try again." }); return; }
      const d = r.data; if (d.demo) { setTest(d); return; }
      if (!window.Razorpay) await new Promise<void>((ok, no) => { const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => ok(); s.onerror = no; document.head.append(s); });
      new window.Razorpay({ key: d.keyId, order_id: d.order, amount: d.amount, currency: "INR", name: d.business, description: "PG dues", prefill: { name: d.name, contact: d.phone }, theme: { color: "#0a6360" },
        method: { upi: true, card: true, netbanking: false, wallet: false, emi: false, paylater: false },
        config: { display: { blocks: { ok: { name: "UPI or debit card", instruments: [{ method: "upi" }, { method: "card", types: ["debit"] }] } }, sequence: ["block.ok"], preferences: { show_default_blocks: false } } },
        handler: (x: any) => finish(done(fd({ order: x.razorpay_order_id, payment: x.razorpay_payment_id, signature: x.razorpay_signature }))) }).open();
    } catch { setRes({ error: "The payment page could not open. Check your internet and try again." }); } finally { setBusy(false); }
  }
  return <><form className="stack" onSubmit={start}>{balance ? <><label>Amount to pay (₹)<small>You can pay part of it now.</small><input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></label><button className="btn" disabled={busy}>{busy ? "Please wait" : "Pay by UPI or debit card"}</button></> : null}
    <div role="status">{res?.error ? <p className="msg error">{res.error}</p> : res?.ok ? <p className="msg ok">{res.ok}</p> : null}</div></form>
    <dialog ref={dlg} onClose={() => setTest(null)}><div className="stack"><h2>Practice payment</h2><p>No real money moves. Choose what should happen.</p>
      {[["upi", "UPI payment succeeds"], ["debit", "Debit card succeeds"], ["credit", "Try a credit card"], ["fail", "Payment fails"]].map(([k, l]) => <button key={k} className="btn quiet" onClick={() => { const o = test.order; setTest(null); finish(demo(fd({ order: o, how: k }))); }}>{l}</button>)}</div></dialog></>;
}

type T = { id: string; kind: "request" | "routine" | "meal"; title: string; detail: string; department: string; worker: string | null; done: string | null };
export function Board({ tasks, workers, action }: { tasks: T[]; workers: { id: string; name: string; department: string }[]; action: Action }) {
  const [task, setTask] = useState<T | null>(null), [who, setWho] = useState(""), [pin, setPin] = useState(""), [res, setRes] = useState<Result | null>(null), [busy, setBusy] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null), router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), 30000); return () => clearInterval(t); }, [router]);
  useEffect(() => { if (task) dlg.current?.showModal(); else dlg.current?.close(); }, [task]);
  useEffect(() => { if (!res?.ok) return; const t = setTimeout(() => setRes(null), 5000); return () => clearTimeout(t); }, [res]);
  const open = (t: T) => { setTask(t); setWho(workers.find((w) => w.name === t.worker)?.id ?? ""); setPin(""); setRes(null); };
  async function send(p: string) {
    const f = new FormData(); f.set("task_id", task!.id); f.set("kind", task!.kind); f.set("worker_id", who); f.set("pin", p); setBusy(true);
    try { const r = (await action(f)) ?? {}; setRes(r); if (r.ok) setTask(null); } catch { setRes({ error: "No connection. Check the Wi-Fi and try again." }); }
    setPin(""); setBusy(false);
  }
  const press = (n: string) => { if (busy) return; const p = pin + n; setPin(p); setRes(null); if (p.length === 4) send(p); };
  const lanes = [...new Set(tasks.map((t) => t.department))].sort();
  const sorted = task ? [...workers].sort((a, b) => Number(b.department === task.department) - Number(a.department === task.department)) : [];
  return <>
    <div role="status">{res?.ok ? <p className="msg ok" style={{ marginBottom: 16 }}>{res.ok}</p> : null}</div>
    {!tasks.length ? <p className="panel">No tasks for today. New requests from guests will appear here.</p> : null}
    <div className="lanes">{lanes.map((l) => { const mine = tasks.filter((t) => t.department === l), left = mine.filter((t) => !t.done).length; return <section className="lane" key={l}><h2>{l}<span className="muted">{left ? `${left} left` : "All done"}</span></h2>
      {mine.sort((a, b) => Number(!!a.done) - Number(!!b.done)).map((t) => t.done
        ? <div className="task done" key={t.id}><span className="box" aria-hidden>✓</span><span><b>{t.title}</b>{t.done}</span></div>
        : <button className="task" key={t.id} onClick={() => open(t)}><span className="box" aria-hidden /><span><b>{t.title}</b>{t.detail}{t.worker ? <span className="muted"> For {t.worker}</span> : null}</span></button>)}</section>; })}</div>
    <dialog ref={dlg} onClose={() => setTask(null)}>{task ? <div className="stack"><h2>{task.title}</h2>{task.detail ? <p>{task.detail}</p> : null}
      {!who ? <><p>Who finished this?</p><div className="names">{sorted.map((w) => <button key={w.id} onClick={() => setWho(w.id)}>{w.name}</button>)}</div>{!workers.length ? <p>Ask the manager to add workers first.</p> : null}</>
        : <><div className="row spread"><p><b>{workers.find((w) => w.id === who)?.name}</b>, enter your PIN</p><button className="btn quiet" onClick={() => { setWho(""); setPin(""); setRes(null); }}>Not you?</button></div>
          <div className="dots" aria-label={`${pin.length} of 4 digits entered`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? "on" : ""} />)}</div>
          <div className="pad">{[..."123456789"].map((n) => <button key={n} onClick={() => press(n)}>{n}</button>)}<span /><button onClick={() => press("0")}>0</button><button aria-label="Delete last digit" onClick={() => setPin(pin.slice(0, -1))}>⌫</button></div></>}
      <div role="alert">{res?.error ? <p className="msg error">{res.error}</p> : null}</div><button className="btn quiet" onClick={() => setTask(null)}>Cancel</button></div> : null}</dialog></>;
}

/** A folding section that starts open or closed and then stays as the person left it. */
export function Fold({ start, title, children, button }: { start: boolean; title: string; children: React.ReactNode; button?: boolean }) {
  const [first] = useState(start); return <details open={first}><summary className={button ? "btn quiet" : undefined}>{title}</summary><div className={button ? "stack open" : undefined}>{children}</div></details>;
}
