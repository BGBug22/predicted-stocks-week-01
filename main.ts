// predicted-stocks-week-01 bot skeleton (dry-run default, no credentials bundled)
// Live mode requires CT_API_KEY + COMMIT8 env vars set OUTSIDE the repo.
// Strategy: low-variance diversified ETF basket, small staggered market buys
// across remaining NYSE sessions, then hold. MPPM(gamma=10) punishes variance,
// so size is deliberately small vs the $100k paper balance.
import { appendFileSync, copyFileSync, existsSync, mkdirSync } from "node:fs";

type Order = {
  client_order_id: string;
  symbol: string;
  asset_class: "stock";
  side: "buy" | "sell";
  notional: string;
  type: "market";
  time_in_force: "day";
};

// Basket + per-order notional (paper USD). 4 symbols x 3 sessions = 12 buys,
// satisfying >=10 fills if all fill; each order is 0.5% of paper equity,
// far under the 25% size cap. Total deployed ~6% of equity.
export const BASKET: string[] = ["SPY", "QQQ", "DIA", "IWM"];
export const NOTIONAL_PER_ORDER = "500";
export const SESSIONS_UTC: string[] = [
  "2026-12-28T14:45:00Z", // Mon 09:45 EST, 15 min after open
  "2026-12-29T14:45:00Z",
  "2026-12-30T14:45:00Z",
];

export function buildOrders(commit8: string, sessionIdx: number): Order[] {
  if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error("COMMIT8 must be 8 hex chars");
  return BASKET.map((symbol, i) => ({
    client_order_id: `mf1.${commit8}.${sessionIdx * BASKET.length + i + 1}`,
    symbol,
    asset_class: "stock",
    side: "buy",
    notional: NOTIONAL_PER_ORDER,
    type: "market",
    time_in_force: "day",
  }));
}

function log(event: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...event });
  console.log(line);
  mkdirSync("logs", { recursive: true });
  appendFileSync("logs/bot.jsonl", line + "\n");
}

async function placeOrder(order: Order, apiKey: string): Promise<unknown> {
  const res = await fetch("https://predicted.gg/v1/orders", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(order),
  });
  const body: unknown = await res.json().catch(() => ({}));
  log({ event: "order_response", status: res.status, order, body });
  if (!res.ok) throw new Error(`order refused: HTTP ${res.status}`);
  return body;
}

async function main(): Promise<void> {
  // Entrypoint contract: copy PREDICTED.json to /output/PREDICTED.json when present.
  const bind = new URL("./PREDICTED.json", import.meta.url);
  if (existsSync(bind)) { mkdirSync("/output", { recursive: true }); copyFileSync(bind, "/output/PREDICTED.json"); }
  const dryRun = process.argv.includes("--dry-run") || !process.env.CT_API_KEY;
  const commit8 = process.env.COMMIT8 ?? "00000000";
  const today = SESSIONS_UTC.findIndex((s) => s.slice(0, 10) === new Date().toISOString().slice(0, 10));
  const sessionIdx = process.env.SESSION_IDX ? Number(process.env.SESSION_IDX) : today;
  if (!dryRun && (commit8 === "00000000" || !SESSIONS_UTC[sessionIdx])) { throw new Error("STOP: COMMIT8 is not set, or today is not a race session"); }
  const orders = buildOrders(commit8, Math.max(0, sessionIdx));
  if (dryRun) {
    for (const o of orders) log({ event: "dry_run_order", order: o });
    log({ event: "dry_run_done", orders: orders.length, note: "no network call, no credentials" });
    return;
  }
  for (const o of orders) await placeOrder(o, process.env.CT_API_KEY as string);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: Error) => { log({ event: "fatal", error: e.message }); process.exit(1); });
}
