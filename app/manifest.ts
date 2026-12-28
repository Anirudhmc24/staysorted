import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  // No start_url: each person's shortcut opens the page they installed from (staff, guest link or tablet).
  return { name: "StaySorted", short_name: "StaySorted", display: "standalone", background_color: "#eef3f4", theme_color: "#0d3347", icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}
