/**
 * A local trading agent — the "runs on your own machine" half of the SDK.
 *
 * Keys live in `.env`; nothing is stored by the SDK. Compare with
 * `browser-vault.ts`, which is the same trading code against an encrypted
 * on-device vault: only the `credentials:` line differs.
 *
 * Run: cp .env.sample .env && $EDITOR .env
 *      npx tsx examples/local-agent.ts
 */
import { TtcClient } from "@tetrac/sdk";
import { EnvCredentials, resolveBaseUrlFromEnv } from "@tetrac/sdk/node";

const VENUE = "binance";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
  // Honours TTC_BASE_URL so you can point the agent at a local server. Read
  // explicitly rather than ambiently: the SDK core never touches `process.env`,
  // because under a bundler that value is frozen at build time.
  baseUrl: resolveBaseUrlFromEnv(),
  credentials: new EnvCredentials(),
});

async function main() {
  // Which venues are actually configured? Handy for failing early with a useful
  // message instead of on the first call.
  const configured = new EnvCredentials().list();
  console.log("venues with credentials:", configured.join(", ") || "(none)");
  if (!configured.includes(VENUE)) {
    throw new Error(`Set ${VENUE.toUpperCase()}_API_KEY and _API_SECRET in .env.`);
  }

  // ── Account state, normalized across all 34 venue adapters ──
  const balances = await ttc.exchanges.getBalance(VENUE);
  for (const b of balances.filter((b) => Number(b.balance) > 0)) {
    console.log(`  ${b.asset.padEnd(6)} ${b.balance} (${b.available} available)`);
  }

  const positions = await ttc.exchanges.getPositions(VENUE);
  for (const p of positions) {
    // `direction` is trustworthy even when the venue omits a side label — the
    // SDK infers it from the sign of the size rather than guessing "long".
    const pnl = p.pnl >= 0 ? `+${p.pnl}` : `${p.pnl}`;
    console.log(`  ${p.symbol} ${p.direction} ${p.size} @ ${p.entryPrice} → ${pnl}`);
  }
  if (positions.length === 0) console.log("  (flat)");

  const orders = await ttc.exchanges.getOrders(VENUE);
  console.log(`  ${orders.length} resting order(s)`);

  // ── Market data needs no venue credentials ──
  const funding = await ttc.markets.fundingRates({ symbol: "BTCUSDT" });
  console.log("BTC funding entries:", funding.data.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
