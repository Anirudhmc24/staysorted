import { StockTabs } from "@/components/stock-tabs"; import { scope } from "@/lib/auth"; import { ChoosePg } from "@/components/pg-gate";
export default async function Stock({ children }: { children: React.ReactNode }) { const { props, current } = await scope(); return <><h1>Stock</h1>{current ? <><StockTabs />{children}</> : <ChoosePg props={props} what="stock" />}</>; }
