/**
 * Session auth example (registered Tetracusers).
 *
 * Run: TTC_TOKEN=… TTC_PUBKEY=… npx tsx examples/session-auth.ts
 */
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

async function main() {
  // Top gainers on Binance with at least $10M of 24h volume.
  const tickers = await ttc.markets.hybridTickers({
    exchange: "binance",
    minimumVolume: 10_000_000,
    up: 5,
  });
  console.log("hybrid tickers:", tickers.cached ? "(cached)" : "(fresh)");

  const funding = await ttc.markets.fundingRates({ symbol: "BTCUSDT" });
  console.log("BTC funding entries:", funding.data.length);

  const news = await ttc.intelligence.news();
  console.log("latest headline:", news.items[0]?.title);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
