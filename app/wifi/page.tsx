import { existsSync } from "node:fs"; import { networkInterfaces } from "node:os"; import { join } from "node:path"; import QR from "qrcode"; import { notFound } from "next/navigation"; import { isDemo } from "@/lib/db";
/** Shown only while testing on a local Wi-Fi: how to connect phones and tablets. */
export default async function Wifi() {
  if (!isDemo()) notFound();
  const score = (n: string, a: string) => (/virtual|vmware|vbox|vethernet|docker|wsl|tailscale|zerotier|^br-|^utun/i.test(n) ? 10 : 0) + (a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : 2);
  const ips = Object.entries(networkInterfaces()).flatMap(([n, l]) => (l ?? []).filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map((a) => ({ n, ip: a.address }))).sort((a, b) => score(a.n, a.ip) - score(b.n, b.ip)), port = process.env.PORT ?? "3000", apk = existsSync(join(process.cwd(), "public", "staysorted.apk"));
  if (!ips.length) return <main className="single stack"><h1>No Wi-Fi found</h1><p>Connect this computer to the PG&apos;s Wi-Fi, then refresh this page.</p></main>;
  const url = `http://${ips[0].ip}:${port}`, qr = await QR.toDataURL(`${url}/wifi`, { margin: 1, width: 480 });
  return <main className="single stack wide"><div><h1>Test on this Wi-Fi</h1><p>Phones and tablets must be on the same Wi-Fi as the computer.</p></div>
    <section className="panel stack"><h2>1. Open this page on the phone</h2><img src={qr} alt={`QR code for ${url}/wifi`} style={{ width: 240, height: 240 }} /><p>Scan it with the camera, or type <b className="num">{url}/wifi</b> in Chrome.</p>{ips.length > 1 ? <p className="hint">If that does not open, try: {ips.slice(1, 5).map((i) => `${i.ip}:${port}/wifi`).join(", ")}</p> : null}</section>
    <section className="panel stack"><h2>2. Start using it</h2>{apk ? <><a className="btn" href="/staysorted.apk" download>Download the Android app</a><p className="hint">Android will ask you to allow installs from your browser. That is expected for a test app that is not in the Play Store.</p></> : null}<a className="btn quiet" href="/login">Use it in the browser</a><p className="hint">Works on iPhone too.</p></section>
    <section className="panel stack tight"><h2>Test logins</h2><p>Owner: owner@example.com<br />Manager: manager@example.com<br />Password: sample-pass-1<br />Worker PIN: 1234</p><p className="note">Everyone on this Wi-Fi can see these logins. Use made-up names and numbers only, not real guest details.</p></section></main>;
}
