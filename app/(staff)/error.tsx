"use client";
import { startTransition } from "react"; import { useRouter } from "next/navigation";
/** Keeps the menu on screen when one page fails, and really asks for that page again. */
export default function Failed({ reset }: { reset: () => void }) {
  const router = useRouter();
  return <div className="panel stack"><h1>This page did not load</h1><p>Check your internet connection, then try again.</p><div><button className="btn" onClick={() => startTransition(() => { router.refresh(); reset(); })}>Try again</button></div></div>;
}
