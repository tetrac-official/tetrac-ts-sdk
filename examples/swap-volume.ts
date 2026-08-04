/**
 * Historical DEX swap volume — the 30-day trend behind today's number.
 *
 * `swapVolume()` returns the accumulated daily series: one entry per UTC day,
 * each holding that day's *peak* aggregate 24h volume, with the last 30 days
 * retained. So it answers "is flow building or draining?" — for the current
 * number, use `volumeSnapshot()` (see volume-snapshot.ts).
 *
 * Two things follow from how the series is built, and both show up below:
 *  - The window fills in over time. A fresh deployment returns `[]`, and that is
 *    a valid response, not a failure.
 *  - Days advance when the endpoint is written to, so a quiet stretch leaves a
 *    gap rather than a zero. Read `data.length` as "days recorded", not "days
 *    elapsed".
 *
 * Run: TTC_TOKEN=… TTC_PUBKEY=… npx tsx examples/swap-volume.ts
 */
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

const DAY_MS = 86_400_000;
const BLOCKS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

function usd(value: number): string {
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

/** Scaled between the window's own min and max — the shape matters, not the axis. */
function sparkline(values: number[]): string {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  return values
    .map((v) => {
      const i = Math.min(BLOCKS.length - 1, Math.floor(((v - min) / span) * BLOCKS.length));
      return BLOCKS[i] ?? BLOCKS[0];
    })
    .join("");
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

async function main() {
  const history = await ttc.markets.swapVolume();

  // Sort rather than trusting insertion order: entries are upserted by date, so
  // a backfill can land out of order.
  const days = history.data
    .filter((d): d is { date: string; volume: number } =>
      typeof d.date === "string" && typeof d.volume === "number")
    .sort((a, b) => a.date.localeCompare(b.date));

  if (days.length === 0) {
    console.log("No history yet — the series starts empty and fills in one day at a time.");
    return;
  }

  const first = days[0]!;
  const last = days[days.length - 1]!;
  const volumes = days.map((d) => d.volume);

  console.log(`${days.length} day(s) recorded, ${first.date} → ${last.date}`);

  // Days recorded vs days elapsed. A gap means nobody polled the endpoint that
  // day; treating the series as contiguous is how you end up drawing a cliff
  // that never happened.
  const elapsed = Math.round((Date.parse(last.date) - Date.parse(first.date)) / DAY_MS) + 1;
  if (elapsed > days.length) {
    console.log(`  ${elapsed - days.length} day(s) missing in that span — the series has gaps.`);
  }

  const staleDays = Math.round((Date.now() - Date.parse(last.date)) / DAY_MS);
  if (staleDays >= 2) {
    console.log(`  last entry is ${staleDays} days old — the series has stopped advancing.`);
  }

  console.log(`\n${sparkline(volumes)}  ${usd(Math.min(...volumes))} … ${usd(Math.max(...volumes))}\n`);

  const peak = Math.max(...volumes);
  for (const d of days.slice(-14)) {
    const bar = "█".repeat(Math.max(1, Math.round((d.volume / peak) * 30)));
    console.log(`${d.date}  ${usd(d.volume).padStart(9)}  ${bar}`);
  }

  // ── Trend: last 7 days against the 7 before them ──
  // Averaged, not endpoint-to-endpoint, so one outlier day doesn't decide it.
  const recent = mean(volumes.slice(-7));
  const prior = mean(volumes.slice(-14, -7));
  if (prior > 0) {
    const change = ((recent - prior) / prior) * 100;
    const direction = change > 5 ? "rising" : change < -5 ? "falling" : "flat";
    console.log(
      `\n7d avg ${usd(recent)} vs prior 7d ${usd(prior)} — ${direction} ` +
        `(${change >= 0 ? "+" : ""}${change.toFixed(1)}%)`,
    );
  } else {
    console.log("\nNot enough history for a 7d-over-7d comparison yet.");
  }

  const peakDay = days.find((d) => d.volume === peak);
  console.log(`peak: ${usd(peak)} on ${peakDay?.date}`);
  console.log(`latest: ${usd(last.volume)} — ${((last.volume / peak) * 100).toFixed(0)}% of peak`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
