// The PG at dusk. Each window is a room with one pane for each bed. A pane is lit when someone lives there, dark when vacant, rose when they are leaving.
export type Win = "on" | "off" | "leaving";
export type House = { floors: Win[][][] }; // floors from the top, then rooms, then beds
const PAINT = [["#f3d3b8", "#dfb594"], ["#e9b7b0", "#d1958f"], ["#cfe0d3", "#a9c6b2"], ["#f0dca6", "#d9bf7c"]], H = 20, GX = 7, FH = 34;
const wide = (room: Win[]) => (room.length === 1 ? 15 : room.length * 9), span = (f: Win[][]) => f.reduce((n, x) => n + wide(x) + GX, GX);
export function Scene({ houses, label, height = 190, glow, room = 0, side, className = "" }: { houses: House[]; label?: string; height?: number; glow?: boolean; room?: number; side?: boolean; className?: string }) {
  const hs = houses.slice(0, 4).map((h, i) => { const floors = h.floors.slice(0, 12).map((f) => f.slice(0, 20)); return { floors, w: Math.max(80, ...floors.map(span)) + 14, h: floors.length * FH + 30, paint: PAINT[i % PAINT.length] }; });
  const gap = 26, total = hs.reduce((n, h) => n + h.w, 0) + gap * (hs.length - 1), tall = Math.max(60, ...hs.map((h) => h.h)), k = Math.min(1.5, (side ? 150 : 300) / total, (height - 44 - room) / tall), ground = height - 14; let x = side ? 338 - total * k : (390 - total * k) / 2, n = 0;
  return <svg className={`scene ${className}`} viewBox={`0 0 390 ${height}`} preserveAspectRatio={side || className === "wide" ? "xMaxYMax meet" : "xMidYMax meet"} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <defs><linearGradient id={`dusk${height}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={height}><stop offset="0" stopColor="#0d3347" /><stop offset=".55" stopColor="#22707a" /><stop offset="1" stopColor="#f2a765" /></linearGradient></defs>
    <rect x="-900" y="-900" width="2190" height={height + 900} fill={`url(#dusk${height})`} />{side || (x + total * k > 306 && ground - (tall + 20) * k < 48) ? null : <path d="M336 21a13 13 0 1 1-16 17a11.5 11.5 0 0 0 16-17z" fill="#fff3d0" />}
    {[[40, 22], [92, 48], [146, 16], [236, 28], [286, 62], [18, 74], [368, 88], [-60, 40], [-140, 70], [-230, 30], [-320, 60], [-410, 24], [330, -34], [30, -110], [350, -130]].filter(([a, b]) => (!side || a > 200 || a < 0) && !(room && a > 80 && a < 300 && b < 36 && b > -60)).map(([a, b]) => <circle key={a} cx={a} cy={b} r="1.3" fill="#fff" opacity=".75" />)}
    <path d={`M-900 ${ground}V${height - 58}H-60v-14h34v10h40v-22h30v30h52v-12h36v18h60v-26h44v22h50v-12h40v20h50v-24h36v14H1290V${ground}Z`} fill="#0d3347" opacity=".34" />
    <rect x="-900" y={ground} width="2190" height="14" fill="#0b2a3a" />
    {hs.map((h, i) => { const at = x; x += (h.w + gap) * k; const top = -h.h; return <g key={i} transform={`translate(${at} ${ground}) scale(${k})`}>
      <g fill="#142b36"><rect x="10" y={top - 17} width="22" height="15" rx="3" /><rect x="13" y={top - 21} width="16" height="5" rx="2" /><path d={`M13 ${top - 3}v4M29 ${top - 3}v4`} stroke="#142b36" strokeWidth="2.5" /></g>
      <path d={`M${h.w - 48} ${top - 1}v-15M${h.w - 10} ${top - 1}v-15M${h.w - 48} ${top - 15}q19 6 38 0`} stroke="#142b36" strokeWidth="1.6" fill="none" /><path d={`M${h.w - 42} ${top - 13}h8v9h-8zM${h.w - 23} ${top - 13}h7v7h-7z`} fill="#c9406a" /><path d={`M${h.w - 32} ${top - 12}h7v10h-7z`} fill="#fff3d0" />
      <rect y={top} width={h.w} height={h.h} fill={h.paint[0]} /><rect x={h.w - 9} y={top} width="9" height={h.h} fill={h.paint[1]} /><rect x="-4" y={top - 3} width={h.w + 8} height="7" rx="2" fill="#fff8ee" />
      {h.floors.map((f, r) => { const y = top + 12 + r * FH; let at = (h.w - 6 - span(f)) / 2 + GX; return <g key={r}><rect x="0" y={y + H + 5} width={h.w} height="3" fill={h.paint[1]} />{f.map((room, c) => { const w0 = wide(room), left = at, one = room.length === 1, pw = w0 / room.length; at += w0 + GX; return <g key={c}><rect x={left - 1.5} y={y - 1.5} width={w0 + 3} height={H + 3} rx="2.5" fill="#fff8ee" />
        {room.map((s, i) => <rect key={i} className={glow && s !== "off" ? "lit" : undefined} style={glow && s !== "off" ? { animationDelay: `${(n++ % 23) * 35}ms` } : undefined} x={left + i * pw + (one ? 0 : 0.5)} y={y} width={pw - (one ? 0 : 1)} height={H} rx="1.2" fill={s === "on" ? "#ffcf5c" : s === "leaving" ? "#ec7f9b" : "#2b4a58"} />)}
        <path d={one ? `M${left + w0 / 2} ${y}v${H}M${left} ${y + 8}h${w0}` : `M${left} ${y + 8}h${w0}`} stroke="#5d4310" strokeWidth="1" opacity=".38" /></g>; })}</g>; })}
      <rect x={h.w / 2 - 10} y="-19" width="17" height="19" rx="2" fill="#0b6b70" /><circle cx={h.w / 2 + 3} cy="-9" r="1.4" fill="#ffcf5c" /></g>; })}
    <g transform={`translate(30 ${ground})`}><path d="M0 0V-26" stroke="#3b2b22" strokeWidth="4" /><circle cy="-36" r="15" fill="#1c5b4d" /><circle cx="-10" cy="-28" r="10" fill="#174c41" /><circle cx="10" cy="-27" r="11" fill="#236a59" /></g>
    <g transform={`translate(356 ${ground})`}><ellipse cy="-9" rx="21" ry="12" fill="#1c5b4d" />{[[-13, -12], [-5, -18], [4, -11], [12, -14], [-1, -7], [9, -5], [-9, -5]].map(([a, b]) => <circle key={a} cx={a} cy={b} r="3.3" fill="#d94f7c" />)}</g></svg>;
}
/** A stand-in building for pages that have no live numbers. */
export const SAMPLE: House[] = [{ floors: ["10111", "11011", "01110", "11101"].map((f) => [...f].map((x) => [x === "1" ? "on" : "off"] as Win[])) }];
