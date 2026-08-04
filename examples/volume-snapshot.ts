/**
 * Cross-exchange 24h volume — one call instead of 30 exchange APIs.
 *
 * `volumeSnapshot()` returns one row per venue adapter, CEX and DEX side by
 * side, already denominated in USD. That is the cheap way to answer "where is
 * the flow today?" — and, with `totalOpenInterest`, "is that flow taking
 * positions or churning them?".
 *
 * The server caches the snapshot for 60s, so polling faster than that returns
 * the same payload with `cached: true`. There is no upstream cost to that, but
 * there is no new data either.
 *
 * Run: TTC_TOKEN=… TTC_PUBKEY=… npx tsx examples/volume-snapshot.ts
 */
import { TtcClient } from "@tetrac/sdk";
import type { VolumeSnapshotEntry } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

/** Venue volumes span six orders of magnitude, so raw numbers do not compare by eye. */
function usd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

const name = (v: VolumeSnapshotEntry) => v.displayName ?? v.exchange ?? "(unnamed)";

async function main() {
  const snapshot = await ttc.markets.volumeSnapshot();
  const asOf = new Date(snapshot.timestamp ?? Date.now()).toISOString();
  console.log(
    `${snapshot.data.length} venues, ${snapshot.cached ? "cached" : "fresh"}, as of ${asOf}`,
  );

  // A failed adapter is normal, not an outage: one exchange rate-limits or
  // times out and comes back `status: "error"` with a zeroed row while every
  // other venue in the same response is good. Drop those rather than letting
  // the zeros land in the totals and shares below.
  const failed = snapshot.data.filter((v) => v.status === "error");
  if (failed.length > 0) {
    console.log(`skipping ${failed.length} venue(s) that errored: ${failed.map(name).join(", ")}`);
  }

  const venues = snapshot.data
    .filter((v) => v.status !== "error" && (v.totalVolume24h ?? 0) > 0)
    .sort((a, b) => (b.totalVolume24h ?? 0) - (a.totalVolume24h ?? 0));

  if (venues.length === 0) {
    console.log("No venue reported volume — every adapter is down, which is worth alerting on.");
    return;
  }

  const total = venues.reduce((sum, v) => sum + (v.totalVolume24h ?? 0), 0);
  const leader = venues[0]?.totalVolume24h ?? 1;
  console.log(`\naggregate 24h volume: ${usd(total)}\n`);

  for (const [i, v] of venues.slice(0, 15).entries()) {
    const vol = v.totalVolume24h ?? 0;
    const share = `${((vol / total) * 100).toFixed(1)}%`;
    const bar = "█".repeat(Math.max(1, Math.round((vol / leader) * 24)));
    console.log(
      `${String(i + 1).padStart(2)}. ${name(v).padEnd(16)}${usd(vol).padStart(9)}` +
        `  ${share.padStart(6)}  ${bar}`,
    );
  }

  // Concentration, in one number: if the top three venues carry most of it,
  // routing a large order anywhere else is paying for depth that isn't there.
  const top3 = venues.slice(0, 3).reduce((sum, v) => sum + (v.totalVolume24h ?? 0), 0);
  console.log(`\ntop 3 carry ${((top3 / total) * 100).toFixed(0)}% of the tape`);

  // ── Open interest tells you something volume alone doesn't ──
  // High OI against modest volume is a book holding positions; the inverse is
  // churn. Spot-only venues report 0, so they drop out of this ranking.
  const perps = venues
    .filter((v) => (v.totalOpenInterest ?? 0) > 0)
    .sort((a, b) => (b.totalOpenInterest ?? 0) - (a.totalOpenInterest ?? 0));

  if (perps.length > 0) {
    console.log("\nopen interest (perp venues), with OI as a multiple of daily volume:");
    for (const v of perps.slice(0, 8)) {
      const oi = v.totalOpenInterest ?? 0;
      const turnover = (oi / (v.totalVolume24h ?? 1)).toFixed(2);
      console.log(`  ${name(v).padEnd(16)}${usd(oi).padStart(9)}  ${turnover}× volume`);
    }
  }

  // ── One venue, same cached snapshot ──
  // The `exchange` filter is applied server-side against the payload already
  // fetched above, so it costs nothing extra upstream. It matches the adapter
  // id (`v.exchange`) case-insensitively — not the display name.
  const VENUE = "binance";
  const single = await ttc.markets.volumeSnapshot({ exchange: VENUE });
  const row = single.data[0];
  if (!row) {
    console.log(`\n${VENUE} is not in this snapshot — check the adapter id, not the display name.`);
    return;
  }
  console.log(
    `\n${name(row)}: ${usd(row.totalVolume24h ?? 0)} volume` +
      (row.tvl ? `, ${usd(row.tvl)} TVL` : "") +
      (row.chain ? ` (${row.chain})` : ""),
  );

  // `markets` is the venue's per-symbol detail, left loosely typed because its
  // shape follows whatever the adapter reports. Narrow it where you use it.
  const markets = Array.isArray(row.markets) ? (row.markets as { symbol?: string }[]) : [];
  console.log(`  ${markets.length} markets, e.g. ${markets.slice(0, 5).map((m) => m.symbol).join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
