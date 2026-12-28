"use client";
import { useRef, useState } from "react";
/** Draws with a finger or mouse. The signature is saved as lines, so it stays sharp on paper. */
export function SignPad({ name }: { name: string }) {
  const [d, set] = useState(""), box = useRef<SVGSVGElement>(null), last = useRef<[number, number] | null>(null);
  const at = (e: React.PointerEvent): [number, number] => { const r = box.current!.getBoundingClientRect(), c = (v: number, m: number) => Math.max(0, Math.min(m, Math.round(v))); return [c(((e.clientX - r.left) / r.width) * 600, 600), c(((e.clientY - r.top) / r.height) * 220, 220)]; };
  const add = (cmd: "M" | "L", p: [number, number]) => { last.current = p; set((x) => (x.length > 19000 ? x : `${x}${cmd}${p[0]} ${p[1]}`)); };
  return <div className="sign"><div className="row spread"><b>Sign here</b><button type="button" className="btn quiet small" onClick={() => set("")} disabled={!d}>Clear</button></div>
    <svg ref={box} viewBox="0 0 600 220" role="img" aria-label="Signature box" onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); add("M", at(e)); }} onPointerMove={(e) => { if (!last.current) return; const p = at(e); if (Math.hypot(p[0] - last.current[0], p[1] - last.current[1]) >= 4) add("L", p); }} onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }}>
      <path d="M40 178H560" stroke="#9db3ba" strokeWidth="1.5" strokeDasharray="5 6" />{d ? <path d={d} className="ink" /> : <text x="300" y="112" textAnchor="middle">Draw your signature with your finger</text>}</svg>
    <p className="hint">{name ? `Signing as ${name}` : "Signing with the name you entered above"}</p><input type="hidden" name="signature" value={d} /></div>;
}
