import { redirect } from "next/navigation"; import { currentStaff } from "@/lib/auth";
export default async function Home() { const s = await currentStaff(); redirect(!s ? "/login" : s.role === "admin" ? "/admin" : "/today"); }
