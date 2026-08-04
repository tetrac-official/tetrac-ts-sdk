/**
 * @tetrac/sdk — TypeScript client for the TetracTrading API (https://tetrac.xyz).
 *
 * This entry is isomorphic: it imports no Node built-in and touches no
 * browser-only global, so it bundles for a browser or an edge runtime with no
 * aliases and no polyfills. Anything that needs `node:*` lives behind a
 * subpath — today that is `@tetrac/sdk/crypto`.
 *
 * **Account auth is not in this package.** Registration and login are served by
 * `@tetrac/login-sdk`; bring the `authToken` + `publicKey` it mints and pass
 * them to {@link TtcClient}.
 *
 * @packageDocumentation
 */

export { TtcClient, type TtcClientOptions } from "./client.js";

// Auth
export {
  type Authenticator,
  type AuthContext,
  SessionAuthenticator,
  X402Authenticator,
  NoAuthenticator,
  X402Signer,
  type X402SignerOptions,
  type X402PaymentReceipt,
  type KeypairLike,
} from "./auth/index.js";

// Errors
export {
  TtcError,
  TtcApiError,
  TtcAuthError,
  TtcConfigError,
  TtcPaymentError,
  TtcPaymentRequiredError,
  TtcRateLimitError,
  TtcTimeoutError,
} from "./errors.js";

// Config constants
export { DEFAULT_BASE_URL, SDK_VERSION, X402, HEADERS } from "./config.js";

// Transport (advanced use)
export { HttpClient, type FetchLike, type RequestOptions } from "./http.js";

// Resources (for typing / advanced composition)
export { MarketsResource } from "./resources/markets.js";
export { ScannerResource } from "./resources/scanner.js";
export { IntelligenceResource } from "./resources/intelligence.js";
export { ExchangesResource } from "./resources/exchanges.js";

// Account crypto (wallet generation, key derivation, CryptoES) is NOT re-exported
// here: it needs `node:crypto`, and pulling that into this entry is what forced
// browser integrators to alias `crypto` in their bundler. Import it from
// `@tetrac/sdk/crypto` on Node instead.

// All API types
export * from "./types.js";
