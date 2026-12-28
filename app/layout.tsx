import type { Metadata, Viewport } from "next";
import "@fontsource/mukta/latin-400.css"; import "@fontsource/mukta/latin-500.css"; import "@fontsource/mukta/latin-600.css"; import "@fontsource/mukta/latin-800.css";
import "@fontsource/baloo-2/latin-600.css"; import "@fontsource/baloo-2/latin-700.css";
import "./globals.css";
import { Install } from "@/components/client";
export const metadata: Metadata = { title: "StaySorted", description: "Beds, guests, rent and daily work for your PG.", appleWebApp: { capable: true, title: "StaySorted" }, icons: { icon: "/icon-192.png", apple: "/icon-192.png" } };
export const viewport: Viewport = { themeColor: "#0d3347", width: "device-width", initialScale: 1, viewportFit: "cover" };
export const dynamic = "force-dynamic";
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en-IN"><body>{children}<Install /></body></html>; }
