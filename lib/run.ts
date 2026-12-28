import { revalidatePath } from "next/cache";
import { as, type Q } from "./db"; import { requireStaff, type Staff } from "./auth"; import { attempt, UserError, type Result } from "./input";
/** Checks the login, runs the change with that person's own database access, then refreshes the screen. */
export const run = (roles: Staff["role"][], fn: (q: Q, me: Staff) => Promise<Result | void>) => attempt(async () => {
  const me = await requireStaff(...roles), out = await as({ staff: me.id }, (q) => fn(q, me)); revalidatePath("/", "layout"); return out;
});
export const BOTH: Staff["role"][] = ["owner", "manager"];
export const one = <T,>(rows: T[], what: string): T => { if (!rows.length) throw new UserError(`That ${what} could not be found.`); return rows[0]; };
