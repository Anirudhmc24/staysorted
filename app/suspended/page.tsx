import { logout } from "@/app/actions/staff";
export default function Suspended() { return <main className="single stack" style={{ paddingTop: "12vh" }}><h1>This account is on hold</h1><p>Contact the person who provides StaySorted to switch it back on. Your records are kept.</p><form action={logout}><button className="btn quiet">Sign out</button></form></main>; }
