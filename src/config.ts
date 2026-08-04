/**
 * Static configuration for the TetracTrading API.
 *
 * The x402 constants mirror https://tetrac.xyz/.well-known/x402.json. They are the
 * defaults used when paying for a request; every value can be overridden through
 * {@link X402SignerOptions} if the treasury, asset, or price ever changes.
 */

/** Production API origin. */
export const DEFAULT_BASE_URL = "https://tetrac.xyz";

/**
 * Resolve the API origin to use when the caller doesn't pass `baseUrl`
 * explicitly. Honors the `TTC_BASE_URL` environment variable (handy for
 * pointing the SDK at a local dev server, e.g. `http://localhost:3000`) and
 * falls back to {@link DEFAULT_BASE_URL}. The `process` guard keeps this safe
 * in browsers and other non-Node runtimes where `process` is undefined.
 */
export function resolveBaseUrl(): string {
  const fromEnv =
    typeof process !== "undefined" ? process.env?.TTC_BASE_URL?.trim() : undefined;
  return fromEnv ? fromEnv : DEFAULT_BASE_URL;
}

/** SDK version, surfaced in the default `User-Agent`. Keep in sync with package.json. */
export const SDK_VERSION = "0.1.1";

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
