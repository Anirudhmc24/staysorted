// Starts the app with sample data. No accounts needed.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const env = { ...process.env, DEMO: "1" }; delete env.DATABASE_URL;
if (existsSync(".env.local")) console.log("Note: .env.local is present. If the demo refuses to start, rename that file for now.");
const version = JSON.parse(readFileSync("package.json", "utf8")).version, mark = ".next/demo-version";
if (!existsSync(mark) || readFileSync(mark, "utf8") !== version) { console.log("Preparing the app. This happens once."); const r = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env }); if (r.status) process.exit(r.status); writeFileSync(mark, version); }
console.log("\nSample logins (password: sample-pass-1)\n  owner@example.com, manager@example.com, admin@example.com\nWorker PIN on the tablet: 1234\nTo try it on a phone or tablet on the same Wi-Fi, open the Network address below.\n");
spawn(process.execPath, [next, "start", "-p", process.env.PORT ?? "3000"], { stdio: "inherit", env }).on("exit", (c) => process.exit(c ?? 0));
