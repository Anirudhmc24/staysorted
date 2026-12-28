export const dynamic = "force-dynamic";
/** Lets the Android app recognise this server on the Wi-Fi. */
export function GET() { return Response.json({ app: "staysorted" }, { headers: { "cache-control": "no-store" } }); }
