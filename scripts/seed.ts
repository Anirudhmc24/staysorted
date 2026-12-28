// Adds sample guests to a TEST database. Creates Supabase logins for the sample staff with a password you choose.
import { createInterface } from "node:readline/promises";
import { asSystem, driverForScripts } from "../lib/db";
import { createLogin } from "../lib/auth";
import { seedIfEmpty } from "../lib/seed";
if ((await asSystem((q) => q("select 1 from app.staff limit 1"))).length) { console.log("This database already has staff in it. Nothing was added."); process.exit(0); }
const io = createInterface({ input: process.stdin, output: process.stdout });
const password = await io.question("Password for the sample logins (10+ characters): "); io.close();
await asSystem(seedIfEmpty);
for (const s of await asSystem((q) => q("select id,email from app.staff"))) { const a = await createLogin(s.email, password); await asSystem((q) => q("update app.staff set auth_id=$2 where id=$1", [s.id, a])); }
await asSystem((q) => q("delete from app.local_passwords"));
await (await driverForScripts()).close(); console.log("Sample data added: admin@example.com, owner@example.com, manager@example.com");
