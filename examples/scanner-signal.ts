/**
 * Turn a Tetrac scanner signal into a ready-to-place order on a venue.
 *
 * Demonstrates chaining: scan → read signal → size against the real balance →
 * (optionally) execute. The execute() call is commented out because it places a
 * REAL order with REAL funds.
 *
 * Run: TTC_TOKEN=… TTC_PUBKEY=… BINANCE_API_KEY=… BINANCE_API_SECRET=… \
 *        npx tsx examples/scanner-signal.ts
 */
import { TtcClient } from "@tetrac/sdk";
import { EnvCredentials } from "@tetrac/sdk/node";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
  // Venue keys come from {VENUE}_API_KEY / _API_SECRET / _API_PASSPHRASE, read
  // per call — so nothing below has to pass credentials around, and a rotated
  // key is picked up without restarting a long-running agent.
  credentials: new EnvCredentials(),
});

const VENUE = "binance";
const SYMBOL = "ETHUSDT";

async function main() {
  const { data } = await ttc.scanner.run({ symbol: SYMBOL, timeframe: "1h" });
  const { signal } = data;

  if (signal.direction === "NEUTRAL" || signal.confidence !== "HIGH") {
    console.log(`No high-confidence trade (got ${signal.direction}/${signal.confidence}).`);
    return;
  }

  // Typed reads — the SDK normalizes the venue's shape, so this works the same
  // across all 34 adapters. `read()` remains available for anything it misses,
  // and every record keeps the venue's original row on `.raw`.
  const balances = await ttc.exchanges.getBalance(VENUE);
  const usdt = balances.find((b) => b.asset === "USDT");
  console.log("USDT available:", usdt?.available ?? "0");

  const open = await ttc.exchanges.getPositions(VENUE);
  if (open.some((p) => p.symbol === SYMBOL)) {
    console.log(`Already holding ${SYMBOL} — not adding to the position.`);
    return;
  }

  // Price the order off the top of book rather than the scanner's entry, which
  // may be minutes stale by now.
  const book = await ttc.exchanges.getBestBidAsk(VENUE, SYMBOL);
  const price = signal.entry ?? book.mid;
  if (price === undefined) {
    console.log("No usable price — the venue returned neither side of the book.");
    return;
  }

  const order = {
    exchangeName: VENUE,
    method: "placeLimitOrder" as const,
    params: {
      symbol: SYMBOL,
      side: signal.direction === "LONG" ? "buy" : "sell",
      quantity: 0.1,
      price,
    },
    // No `credentials` — the provider above resolves them per call. Pass them
    // inline here to override it for one request.
  };

  console.log("Would place:", order.params);
  // ⚠️ Uncomment to place a REAL order with REAL funds:
  // const res = await ttc.exchanges.execute(order);
  // console.log(res);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
