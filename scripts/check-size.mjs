/**
 * Bundle-size budget for each published entry.
 *
 * The core entry's size is a product feature, not a vanity metric: the whole
 * point of 0.2 is that a browser app pays for what it imports. The regression
 * this guards against is not a slow creep, it is someone adding a convenience
 * import in `src/index.ts` that silently drags a subtree back into every
 * consumer's bundle — which is exactly what `@solana/web3.js` did in 0.1.x, at
 * 58 KB gzipped.
 *
 * Budgets are set with roughly 40% headroom over the current size, so ordinary
 * feature work does not trip them but a structural mistake does. Raising one is
 * fine — do it deliberately, in the same commit as the change, so the diff
 * records the decision.
 *
 * Run: npm run check:size  (after a build)
 */

import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

/** Max gzipped bytes per entry. */
const BUDGETS = {
  "index.js": 8_000,
  "credentials/index.js": 1_000,
  "browser/index.js": 4_000,
  "node/index.js": 1_500,
  "crypto/index.js": 3_000,
  "x402/index.js": 3_000,
};

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
let failed = false;

console.log("Bundle sizes (gzipped):\n");
for (const [entry, budget] of Object.entries(BUDGETS)) {
  let size;
  try {
    size = gzipSync(readFileSync(join(root, "dist", entry))).length;
  } catch {
    console.error(`  MISSING  ${entry} — run \`npm run build\` first`);
    failed = true;
    continue;
  }
  const over = size > budget;
  if (over) failed = true;
  const pct = Math.round((size / budget) * 100);
  console.log(
    `  ${over ? "OVER" : "ok  "}  ${entry.padEnd(22)} ${kb(size).padStart(8)}` +
      `  / ${kb(budget).padStart(8)} budget  (${pct}%)`,
  );
}

if (failed) {
  console.error(
    "\nA budget was exceeded. If the growth is intended, raise the number in " +
      "scripts/check-size.mjs in the same commit — but first check you have not " +
      "pulled a dependency into an entry that should not have it " +
      "(see test/import-boundary.test.ts).",
  );
  process.exit(1);
}
console.log("\nAll entries within budget.");
