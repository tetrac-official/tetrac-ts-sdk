/**
 * @tetrac/sdk — TypeScript client for the TetracTrading API (https://tetrac.xyz).
 *
 * This entry is isomorphic: it imports no Node built-in and touches no
 * browser-only global, so it bundles for a browser or an edge runtime with no
 * aliases and no polyfills. Account crypto lives behind `@tetrac/sdk/crypto` —
 * isomorphic as well, but kept out of the core because most consumers never
 * need it.
 *
 * **Account auth is not in this package.** Registration and login are served by
 * `@tetrac/login-sdk`; bring the `authToken` + `publicKey` it mints and pass
 * them to {@link TtcClient}.
 *
 * @packageDocumentation
 */

export { TtcClient, type TtcClientOptions } from "./client.js";

// Auth. `X402Signer` itself is NOT here — it needs `@solana/web3.js`, so it
// lives at `@tetrac/sdk/x402`. Pass an instance as `TtcClientOptions.x402`;
// the core only knows the `PaymentSigner` shape.
export {
  type Authenticator,
  type AuthContext,
  type PaymentSigner,
  SessionAuthenticator,
  X402Authenticator,
  NoAuthenticator,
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

// Credentials — the interface plus the two isomorphic providers. Runtime-specific
// ones live at `@tetrac/sdk/node` (env) and `@tetrac/sdk/browser` (encrypted vault).
export {
  type CredentialProvider,
  MemoryCredentials,
  staticCredentials,
  hasCredentials,
} from "./credentials/index.js";

// Config constants
export { DEFAULT_BASE_URL, SDK_VERSION, X402, HEADERS } from "./config.js";

// Transport (advanced use)
export { HttpClient, type FetchLike, type RequestOptions } from "./http.js";

// Resources (for typing / advanced composition)
export { MarketsResource } from "./resources/markets.js";
export { ScannerResource } from "./resources/scanner.js";
export { IntelligenceResource } from "./resources/intelligence.js";
export { ExchangesResource } from "./resources/exchanges.js";

// Normalized exchange shapes, plus the primitives they are built from — exported
// so callers can normalize a payload they fetched through `read()` themselves.
export {
  type Balance,
  type BestBidAsk,
  type OpenOrder,
  type Position,
  type PositionDirection,
  toBalances,
  toBestBidAsk,
  toOrders,
  toPositions,
} from "./resources/normalize.js";

// Account crypto (wallet generation, key derivation, CryptoES) is NOT re-exported
// here. It used to be, and because it then imported `node:crypto`, every browser
// integrator had to alias `crypto` in their bundler to compile. It is isomorphic
// now, but it stays behind `@tetrac/sdk/crypto`: `deriveApiKey` is a deliberate
// ~100k-iteration PBKDF2 that has no business in a bundle that only reads tickers.

// All API types
export * from "./types.js";
