import { headers } from "next/headers";
import { guestToken, inviteToken } from "./crypto";
/** Where links should point: APP_URL when set, otherwise the address being used now. */
export async function siteUrl() { const h = await headers(); return process.env.APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto")?.split(",")[0] ?? "http"}://${h.get("host")}`; }
export const guestLink = async (g: { id: string; link_version: number }) => `${await siteUrl()}/g/${guestToken(g.id, g.link_version)}`;
export const inviteLink = async (i: { id: string }) => `${await siteUrl()}/join/${inviteToken(i.id)}`;
