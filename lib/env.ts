// Works with values typed by hand, and with those Supabase sends to Vercel through its integration.
const e = process.env;
/** Database address. The ssl settings are handled in db.ts, so they are removed from the address here. */
export function databaseUrl() {
  const raw = e.DATABASE_URL || e.POSTGRES_URL; if (!raw) return null;
  try { const u = new URL(raw); for (const k of ["sslmode", "supa", "pgbouncer"]) u.searchParams.delete(k); return u.toString(); } catch { return raw; }
}
export const supabaseUrl = () => e.SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL || "";
export const supabaseKey = () => e.SUPABASE_SECRET_KEY || e.SUPABASE_SERVICE_ROLE_KEY || "";
/** Falls back to a Supabase secret, so a test site works straight away. Set APP_SECRET before real use. */
export const appSecret = () => e.APP_SECRET || e.SUPABASE_JWT_SECRET || supabaseKey();
