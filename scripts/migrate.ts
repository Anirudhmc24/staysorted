import { migrate, pgDriver } from "../lib/db";
import { databaseUrl } from "../lib/env";
const url = databaseUrl();
if (!url) { if (process.env.VERCEL) { console.log("No database is connected yet. Connect Supabase, then redeploy."); process.exit(0); } throw new Error("Set DATABASE_URL in .env.local first."); }
const d = await pgDriver(url); await migrate(d); await d.close(); console.log("Database is up to date.");
