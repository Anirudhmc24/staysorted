import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { databaseUrl } from "./env";

export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
interface Driver { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; exec(sql: string): Promise<void>; close(): Promise<void> }

export const isDemo = () => process.env.DEMO === "1";
export const DEPARTMENTS = ["Housekeeping", "Kitchen", "Maintenance", "Security", "Front desk"];

const g = globalThis as unknown as { __pgr?: Promise<Driver> };

export async function pgDriver(url: string): Promise<Driver> {
  const pg = (await import("pg")).default;
  const types = { getTypeParser: (oid: number, f?: any) => (oid === 1082 ? (v: string) => v : pg.types.getTypeParser(oid, f)) };
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10000, keepAlive: true, types: types as any, ssl: local ? undefined : { rejectUnauthorized: process.env.DATABASE_CA ? true : false, ca: process.env.DATABASE_CA } });
  pool.on("error", (e) => console.warn("Idle database connection closed:", e.message)); // without this, one dropped connection stops the server
  if (process.env.VERCEL) (await import("@vercel/functions")).attachDatabasePool(pool); // closes idle connections before Vercel pauses the server
  return {
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await fn(async (s, p) => (await c.query(s, p as any[])).rows);
        await c.query("commit");
        return out;
      } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
    },
    async exec(sql) { await pool.query(sql); },
    async close() { await pool.end(); },
  };
}

export async function liteDriver(dir?: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(dir);
  const opts = { parsers: { 1082: (v: string) => v } }; // keep dates as plain text
  await db.waitReady;
  return {
    tx: (fn) => db.transaction((t) => fn(async (s, p) => (await t.query(s, p as any[], opts)).rows as any)) as any,
    async exec(sql) { await db.exec(sql); },
    async close() { await db.close(); },
  };
}

/** Applies any migration files that have not run yet. */
export async function migrate(d: Driver) {
  // First run only: never set up inside a database that another app already uses.
  const [known] = await d.tx((q) => q("select to_regclass('public.staysorted_migrations') is not null as yes"));
  if (!known.yes) {
    const [other] = await d.tx((q) => q("select (select count(*)::int from pg_tables where schemaname='public') + (select count(*)::int from pg_namespace where nspname='app') as n"));
    if (other.n) throw new Error("This database already belongs to another app. Connect StaySorted to its own empty database.");
  }
  await d.exec("create table if not exists public.staysorted_migrations (name text primary key); alter table public.staysorted_migrations enable row level security;");
  const dir = join(process.cwd(), "supabase", "migrations");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const done = await d.tx((q) => q("select 1 from public.staysorted_migrations where name=$1", [name]));
    if (done.length) continue;
    await d.exec(`begin; ${readFileSync(join(dir, name), "utf8")}; insert into public.staysorted_migrations values ('${name}'); commit;`);
    console.log("Applied", name);
  }
}

async function open(): Promise<Driver> {
  if (isDemo()) {
    if (databaseUrl()) throw new Error("Demo mode cannot be used with DATABASE_URL. Remove one of them.");
    const d = await liteDriver(join(process.cwd(), ".demo-data"));
    await migrate(d);
    const { seedIfEmpty } = await import("./seed");
    await d.tx(seedIfEmpty);
    return d;
  }
  const url = databaseUrl(); if (!url) throw new Error("DATABASE_URL is not set. Run `npm run demo` to try the app, or see README.md.");
  return pgDriver(url);
}
export const setDriver = (d: Driver) => { g.__pgr = Promise.resolve(d); };
const driver = () => (g.__pgr ??= open().catch((e) => { g.__pgr = undefined; throw e; }));
export const driverForScripts = driver;

type Who = { staff?: string; guest?: string; tablet?: string };
/** Runs as the restricted role: the database enforces what this person can see. */
export async function as<T>(who: Who, fn: (q: Q) => Promise<T>): Promise<T> {
  return (await driver()).tx(async (q) => {
    await q("select set_config('app.staff_id',$1,true), set_config('app.guest_id',$2,true), set_config('app.tablet_id',$3,true)",
      [who.staff ?? "", who.guest ?? "", who.tablet ?? ""]);
    await q("set local role stay_app");
    return fn(q);
  });
}
/** Full access. Only for logins, billing runs, confirmed online payments and tablet PIN checks. */
export const asSystem = async <T>(fn: (q: Q) => Promise<T>): Promise<T> => (await driver()).tx(fn);
