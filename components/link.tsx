"use client";
import NextLink, { useLinkStatus } from "next/link";
import { useEffect, useRef, type ComponentProps, type RefObject } from "react";

let last = { href: "", at: 0 }; // the most recent tap that was let through
function Wait({ busy }: { busy: RefObject<boolean> }) {
  const { pending } = useLinkStatus();
  useEffect(() => { busy.current = pending; return () => { busy.current = false; }; }, [pending, busy]);
  return pending ? <i className="wait" aria-hidden /> : null;
}
/** A link that shows at once that it was tapped. Tapping it again while the page is on its way is ignored: Next would otherwise cancel that page and start over. */
export default function Link({ children, onClick, ...p }: ComponentProps<typeof NextLink>) {
  const busy = useRef(false);
  return <NextLink {...p} onClick={(e) => {
    onClick?.(e);
    const arriving = document.querySelector(".skel") && e.currentTarget.href === location.href;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.defaultPrevented) return;
    const href = e.currentTarget.href, again = last.href === href && Date.now() - last.at < 2500;
    if (busy.current || arriving || again) e.preventDefault(); else last = { href, at: Date.now() };
  }}>{children}<Wait busy={busy} /></NextLink>;
}
