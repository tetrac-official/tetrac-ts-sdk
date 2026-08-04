/**
 * @tetrac/sdk — TypeScript client for the TetracTrading API (https://tetrac.xyz).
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
export { AuthResource } from "./resources/auth.js";
export { MarketsResource } from "./resources/markets.js";
export { ScannerResource } from "./resources/scanner.js";
export { IntelligenceResource } from "./resources/intelligence.js";
export { ExchangesResource } from "./resources/exchanges.js";

// Account crypto (Node only) — wallet generation, key derivation, CryptoES.
export {
  deriveApiKey,
  hashPasskeyForServer,
  generateSolanaKeypair,
  generateEvmWallet,
  cryptoEsEncrypt,
  cryptoEsDecrypt,
  randomPasskey,
  generateEmail,
} from "./auth/account.js";

// All API types
export * from "./types.js";
