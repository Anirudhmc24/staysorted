"use client";
export default function Failed({ reset }: { reset: () => void }) { return <main className="single stack" style={{ paddingTop: "12vh" }}><h1>This page did not load</h1><p>Check your internet connection, then try again.</p><div><button className="btn" onClick={reset}>Try again</button></div></main>; }
