/**
 * Static configuration for the TetracTrading API.
 *
 * The x402 constants mirror https://tetrac.xyz/.well-known/x402.json. They are the
 * defaults used when paying for a request; every value can be overridden through
 * {@link X402SignerOptions} if the treasury, asset, or price ever changes.
 */

/**
 * Production API origin.
 *
 * Note the `www.`, and do not "tidy" it away. The apex `tetrac.xyz` answers with
 * a 308 to the www host, and browsers do not follow redirects on a CORS
 * preflight — pointing at the apex fails every cross-origin request before it is
 * sent. Harmless on a server, fatal in a browser, so the browser-safe form is
 * the default.
 */
export const DEFAULT_BASE_URL = "https://www.tetrac.xyz";

/**
 * Resolve the API origin when the caller doesn't pass `baseUrl`.
 *
 * Reads nothing from the environment: this runs in the core, and the core is
 * isomorphic. `process.env` does not exist in a browser, and under a bundler
 * `process.env.TTC_BASE_URL` is *statically replaced at build time*, so an
 * ambient read is either undefined or silently frozen to whatever the bundler
 * saw — neither of which is the runtime configuration a caller expects.
 *
 * Node callers who want env-driven configuration should be explicit:
 *
 * ```ts
 * import { resolveBaseUrlFromEnv } from "@tetrac/sdk/node";
 * new TtcClient({ baseUrl: resolveBaseUrlFromEnv() });
 * ```
 */
export function resolveBaseUrl(): string {
  return DEFAULT_BASE_URL;
}

// Generated from package.json by `scripts/sync-version.mjs` (runs on `prebuild`),
// so the version can never be hand-edited into disagreement with the manifest.
export { SDK_VERSION } from "./version.js";
import { SDK_VERSION } from "./version.js";

/** Default `User-Agent` sent with every request. */
export const DEFAULT_USER_AGENT = `tetrac-sdk/${SDK_VERSION}`;

/**
 * x402 micropayment defaults — a flat $0.05 USDC per paid API call on Solana
 * mainnet. Source of truth: https://tetrac.xyz/.well-known/x402.json.
 */
export const X402 = {
  /** Solana mainnet-beta network identifier (chain genesis hash form). */
  network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
  /** Treasury wallet that must receive the payment. */
  payTo: "2v4XjdTjHK7qKEc8BkCeCWFrZmGSJv32ZGyv27zw3jc5",
  /** USDC SPL mint address. */
  asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  /** Price in the asset's smallest unit (microUSDC) — "50000" = $0.05. */
  amount: "50000",
  /** USDC decimals, required for a checked SPL transfer. */
  decimals: 6,
  /** Server-side payment validity window in seconds. */
  maxTimeoutSeconds: 300,
} as const;

/** HTTP header names used by the API. */
export const HEADERS = {
  authToken: "ttc-auth-token",
  publicKey: "ttc-public-key",
  payment: "x-x402-payment",
  receipt: "x-x402-receipt",
} as const;
