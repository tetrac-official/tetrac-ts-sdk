/**
 * Turn a Tetracscanner signal into a ready-to-place order on a venue.
 *
 * Demonstrates chaining: scan → read signal → (optionally) execute. The
 * execute() call is commented out because it places a REAL order.
 *
 * Run: TTC_TOKEN=… TTC_PUBKEY=… npx tsx examples/scanner-signal.ts
 */
import { TtcClient, type ExchangeActionRequest } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

async function main() {
  const { data } = await ttc.scanner.run({ symbol: "ETHUSDT", timeframe: "1h" });
  const { signal } = data;

  if (signal.direction === "NEUTRAL" || signal.confidence !== "HIGH") {
    console.log(`No high-confidence trade (got ${signal.direction}/${signal.confidence}).`);
    return;
  }

  const order: ExchangeActionRequest = {
    exchangeName: "binance",
    method: "placeLimitOrder",
    params: {
      symbol: "ETHUSDT",
      side: signal.direction === "LONG" ? "buy" : "sell",
      quantity: 0.1,
      price: signal.entry ?? null,
    },
    credentials: {
      apiKey: process.env.BINANCE_API_KEY ?? "",
      apiSecret: process.env.BINANCE_API_SECRET ?? "",
      passphrase: process.env.BINANCE_API_PASSPHRASE ?? "",
    },
  };

  console.log("Would place:", order.params);
  // ⚠️ Uncomment to place a REAL order:
  // const res = await ttc.exchanges.execute(order);
  // console.log(res);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
