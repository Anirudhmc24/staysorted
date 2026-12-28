import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  poweredByHeader: false,
  output: process.env.WIFI_PACK ? "standalone" : undefined, // used by scripts/wifi-pack.mjs
  experimental: { staleTimes: { dynamic: 20 }, /* going back to a tab within 20 seconds is instant; saving anything clears this */ serverActions: { bodySizeLimit: "4mb" } }, // bill photos and PDFs
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
    ] }, { source: "/g/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};
export default config;
