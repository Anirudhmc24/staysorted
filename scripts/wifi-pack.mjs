// Makes a folder that runs the test app on a computer without internet. Usage: node scripts/wifi-pack.mjs <out> <path to node.exe> <path to apk>
import { spawnSync } from "node:child_process"; import { cpSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module"; import { join } from "node:path";
const [out, exe, apk] = process.argv.slice(2), next = createRequire(import.meta.url).resolve("next/dist/bin/next");
rmSync(".next", { recursive: true, force: true }); const r = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env: { ...process.env, DEMO: "1", WIFI_PACK: "1" } }); if (r.status) process.exit(1);
rmSync(out, { recursive: true, force: true }); const app = join(out, "app"); mkdirSync(app, { recursive: true });
cpSync(".next/standalone", app, { recursive: true, dereference: true }); cpSync(".next/static", join(app, ".next/static"), { recursive: true }); cpSync("public", join(app, "public"), { recursive: true }); cpSync("supabase", join(app, "supabase"), { recursive: true }); cpSync("node_modules/@electric-sql/pglite", join(app, "node_modules/@electric-sql/pglite"), { recursive: true });
for (const x of [".demo-data", "android", "tests", "scripts", "node_modules/@img", "node_modules/sharp"]) rmSync(join(app, x), { recursive: true, force: true });
// The build links to packages by shortcuts that point at this computer. Replace each with a small real file.
const mods = join(app, ".next/node_modules"), walk = (d, pre = "") => { for (const n of readdirSync(d)) { const f = join(d, n); if (lstatSync(f).isSymbolicLink()) { const real = (pre + n).replace(/-[0-9a-f]{16}$/, ""); rmSync(f); mkdirSync(f); writeFileSync(join(f, "package.json"), '{"type":"module","exports":"./index.js"}');
  writeFileSync(join(f, "index.js"), `export * from "${real}";\n` + (real === "pg" ? 'export { default } from "pg";\n' : "")); } else if (n.startsWith("@")) walk(f, n + "/"); } };
walk(mods);
const links = readdirSync(app, { recursive: true, withFileTypes: true }).filter((f) => f.isSymbolicLink()); if (links.length) throw new Error("Shortcuts left in the pack: " + links.map((l) => l.name));
if (apk) cpSync(apk, join(app, "public/staysorted.apk")); if (exe) { mkdirSync(join(out, "runtime")); cpSync(exe, join(out, "runtime/node.exe")); }
writeFileSync(join(out, "start.mjs"), `import { spawn } from "node:child_process"; import { createServer } from "node:net"; import { dirname, join } from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const here = dirname(fileURLToPath(import.meta.url)), port = Number(process.env.PORT || 3000);
if (Number(process.versions.node.split(".")[0]) < 20) { console.log("Install Node.js 22 or newer from nodejs.org, then try again."); process.exit(1); }
const free = await new Promise((ok) => { const s = createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true))).listen(port, "0.0.0.0"); });
const page = "http://localhost:" + port + "/wifi", show = () => { const [c, a] = process.platform === "win32" ? ["cmd", ["/c", "start", "", page]] : process.platform === "darwin" ? ["open", [page]] : ["xdg-open", [page]]; try { spawn(c, a, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch {} };
if (!free) { const r = await fetch("http://localhost:" + port + "/api/hello").then((x) => x.text(), () => ""); if (r.includes("staysorted")) { console.log("StaySorted is already running."); show(); } else console.log("Another program is using port " + port + ". Close it and try again."); process.exit(0); }
delete process.env.DATABASE_URL; Object.assign(process.env, { DEMO: "1", NODE_ENV: "production", HOSTNAME: "0.0.0.0", PORT: String(port) }); process.chdir(join(here, "app"));
console.log("Starting StaySorted. Keep this window open while people are testing.\\nClose it to stop.\\n"); await import(pathToFileURL(join(here, "app", "server.js")).href);
for (let i = 0; i < 60; i++) { if (await fetch(page.replace("/wifi", "/login")).then((x) => x.ok, () => false)) break; await new Promise((r) => setTimeout(r, 500)); }
console.log("\\nReady. On this computer, open " + page + " and scan the code with a phone.\\n"); if (!process.env.NO_OPEN) show();
`);
writeFileSync(join(out, "Start on Windows.bat"), '@echo off\r\ntitle StaySorted test server\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" start.mjs\r\necho.\r\npause\r\n');
writeFileSync(join(out, "start-mac-or-linux.command"), '#!/bin/sh\ncd "$(dirname "$0")"\nif ! command -v node >/dev/null; then echo "Install Node.js 22 from nodejs.org first, then open this again."; read x; exit 1; fi\nexec node start.mjs\n', { mode: 0o755 });
writeFileSync(join(out, "READ ME FIRST.txt"), `StaySorted: test it on your Wi-Fi\r
\r
1. Extract the whole zip first. Do not run it from inside the zip.\r
2. Windows: double-click "Start on Windows". If Windows warns you, choose More info, then Run anyway.\r
   Mac: install Node.js 22 from nodejs.org, then right-click "start-mac-or-linux" and choose Open.\r
3. If the firewall asks, allow it on Private networks only.\r
4. A page opens with a QR code. Scan it with a phone on the same Wi-Fi.\r
5. Keep the window open and the computer awake while people are testing.\r
\r
It cannot be found by phones? Set the Wi-Fi to Private in Windows network settings, and check the phone is not on a guest Wi-Fi.\r
Some Wi-Fi routers stop devices from seeing each other (AP isolation). Turn that off, or use a phone hotspot.\r
\r
This is a test copy with made-up guests. Everyone on the Wi-Fi can see the test logins, and nothing is encrypted.\r
Do not enter real guest details, ID numbers or bills. Payments are pretend.\r
To start again with fresh sample data, close the window and delete the folder app\\.demo-data\r
`);
console.log("Packed to", out);
