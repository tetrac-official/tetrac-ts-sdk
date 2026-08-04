/**
 * Type definitions for the TetracTrading API, derived from the OpenAPI spec
 * (https://tetrac.xyz/api, openapi.yaml v1.0.0).
 *
 * Where the spec leaves a payload loosely typed (`type: object` with no
 * properties), the SDK mirrors that as a permissive shape rather than
 * inventing fields. Well-defined schemas (Ticker, FundingRate, ScannerSignal,
 * …) are fully typed.
 */

/** Generic JSON value. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * Common response envelope. Most endpoints wrap their payload as
 * `{ success, data, cached?, timestamp? }`.
 */
export interface Envelope<T> {
  success: boolean;
  data: T;
  cached?: boolean;
  timestamp?: number;
}

// ── Shared schema objects ────────────────────────────────────────────────────

/** A unified market ticker. */
export interface Ticker {
  symbol: string;
  price?: number;
  volume24h?: number;
  changePercent?: number;
  exchange?: string;
  /** Unknown extra fields are passed through untouched. */
  [key: string]: Json | undefined;
}

/** A perpetual-futures funding-rate entry. */
export interface FundingRate {
  symbol: string;
  exchange?: string;
  fundingRate?: number;
  /** ISO-8601 timestamp of the next funding. */
  nextFunding?: string;
  [key: string]: Json | undefined;
}

/** An open-interest snapshot entry. */
export interface OpenInterest {
  symbol: string;
  openInterest?: number;
  openInterestUsd?: number;
  price?: number;
  volumeUsd?: number;
  timestamp?: number;
  [key: string]: Json | undefined;
}

/** A news article with sentiment / impact scoring. */
export interface NewsItem {
  title?: string;
  url?: string;
  time_published?: string;
  summary?: string;
  source?: string;
  impact_score?: number;
  sentiment?: "Positive" | "Negative" | "Neutral";
  [key: string]: Json | undefined;
}

/** An economic-calendar event. */
export interface CalendarEvent {
  date?: string;
  country?: string;
  event?: string;
  currency?: string;
  previous?: number;
  estimate?: number;
  actual?: number;
  impact?: CalendarImpact;
  [key: string]: Json | undefined;
}

/** Trade signal produced by the Tetracscanner. */
export interface ScannerSignal {
  direction: "LONG" | "SHORT" | "NEUTRAL";
  strength?: number;
  confidence?: "HIGH" | "MEDIUM" | "LOW";
  entry?: number;
  stopLoss?: number | null;
  takeProfit1?: number | null;
  takeProfit2?: number | null;
  takeProfit3?: number | null;
  riskRewardRatio?: number | null;
  reasoning?: string;
  [key: string]: Json | undefined;
}

// ── Market Data ───────────────────────────────────────────────────────────────

export type MarketType = "spot" | "futures";

/** Query parameters for {@link MarketsResource.hybridTickers}. */
export interface HybridTickersParams {
  /** Market type filter. */
  type?: MarketType;
  /** Exact symbol match, e.g. `BTCUSDT`. */
  symbol?: string;
  /** Minimum 24h volume in USD. */
  minimumVolume?: number;
  /** Minimum price filter. */
  minimumPrice?: number;
  /** Maximum price filter. */
  maximumPrice?: number;
  /** Only markets up by at least X%. */
  up?: number;
  /** Only markets down by at least X%. */
  down?: number;
  /** Filter by a specific exchange. */
  exchange?: string;
}

/** Response from `GET /api/v1/markets/hybrid-tickers`. */
export interface HybridTickersResponse {
  success: boolean;
  data: {
    spot?: Record<string, Ticker> | Ticker[];
    futures?: Record<string, Ticker> | Ticker[];
  };
  cached?: boolean;
  timestamp?: number;
}

/** Response from `GET /api/v1/markets/funding-rates`. */
export interface FundingRatesResponse {
  success: boolean;
  data: FundingRate[];
  cached?: boolean;
  timestamp?: number;
}

/** Response from `GET /api/v1/markets/open-interest`. */
export interface OpenInterestResponse {
  success: boolean;
  data: OpenInterest[];
  marketsCount?: number;
  timestamp?: number;
}

/** New-listings delta payload. */
export interface ListingsData {
  newListings: Ticker[];
  /** Total symbols currently tracked (spot + perp). */
  totalCount?: number;
  /** Size of the known-symbols set before this snapshot. */
  previousCount?: number;
}

/** Response from `GET`/`POST /api/v1/markets/listings`. */
export interface ListingsResponse {
  success: boolean;
  data: ListingsData;
  timestamp?: number;
  cached?: boolean;
}

/** A single cross-exchange volume entry. */
export interface VolumeSnapshotEntry {
  exchange?: string;
  volume24h?: number;
  pairCount?: number;
  [key: string]: Json | undefined;
}

/** Response from `GET /api/v1/markets/volume-snapshot`. */
export interface VolumeSnapshotResponse {
  success: boolean;
  data: VolumeSnapshotEntry[];
  cached?: boolean;
  timestamp?: number;
}

/** A single day of DEX swap volume. */
export interface SwapVolumeEntry {
  date?: string;
  totalVolume?: number;
  volume?: number;
  perChainVolumes?: Record<string, number>;
  timestamp?: number;
  [key: string]: Json | undefined;
}

/** Response from `GET /api/v1/markets/swap-volume`. */
export interface SwapVolumeResponse {
  success: boolean;
  data: SwapVolumeEntry[];
  timestamp?: number;
}

// ── Technical Analysis ─────────────────────────────────────────────────────────

export type ScannerTimeframe =
  | "1m" | "5m" | "15m" | "30m"
  | "1h" | "2h" | "4h" | "6h" | "12h"
  | "1d" | "1w";

/** Query parameters for {@link ScannerResource.run}. */
export interface ScannerParams {
  /** Symbol to scan, e.g. `BTCUSDT`. Required. */
  symbol: string;
  /** Kline interval. Defaults to `1h` server-side. */
  timeframe?: ScannerTimeframe;
  /** Number of bars to analyze (max 1000). */
  bars?: number;
  /** Lookback window for swing detection. */
  swingStrength?: number;
}

/** Response from `GET /api/v1/markets/ttc-scanner`. */
export interface ScannerResponse {
  success: boolean;
  timestamp?: number;
  params?: Record<string, Json>;
  data: {
    symbol: string;
    price?: number;
    signal: ScannerSignal;
    /** Per-timeframe scan results (shape varies). */
    scans?: Json;
    /** Bull / bear scoring breakdown. */
    scoring?: Json;
  };
}

// ── Market Intelligence ─────────────────────────────────────────────────────────

/** Response from `GET /api/v1/markets/news`. */
export interface NewsResponse {
  success: boolean;
  items: NewsItem[];
  timestamp?: number;
}

export type InsightType = "summary" | "analysis" | "report";

/** Query parameters for {@link IntelligenceResource.insights}. */
export interface InsightsParams {
  /** Free-text query, e.g. `BTC outlook`. Required. */
  query: string;
  /** Depth of the generated analysis. Defaults to `summary`. */
  type?: InsightType;
  /** Max number of similar tickers to return. Defaults to 10. */
  limit?: number;
}

/** Response from `GET /api/v1/markets/insights`. */
export interface InsightsResponse {
  success: boolean;
  data: {
    query?: string;
    /** LLM-generated analysis text. */
    insights?: string;
    /** Ranked similar tickers (Binance spot, volume >= $1M). */
    tickers?: Array<Ticker & { description?: string }>;
    timestamp?: number;
  };
}

export type CalendarImpact = "Low" | "Medium" | "High";

/** Query parameters for {@link IntelligenceResource.calendar}. */
export interface CalendarParams {
  /** Country filter, e.g. `US`. */
  country?: string;
  /** Impact filter. */
  impact?: CalendarImpact;
  /** Free-text search, e.g. `CPI`. */
  search?: string;
  /** Inclusive start date (`YYYY-MM-DD`). */
  from?: string;
  /** Inclusive end date (`YYYY-MM-DD`). */
  to?: string;
}

/** Response from `GET /api/v1/markets/calendar`. */
export interface CalendarResponse {
  success: boolean;
  data: {
    events: CalendarEvent[];
    fromCache?: boolean;
  };
  timestamp?: number;
}

/** A GeoJSON feature describing a market "quake" event. */
export interface QuakeFeature {
  type: "Feature";
  geometry: Json;
  properties: {
    symbol?: string;
    exchange?: string;
    magnitude?: number;
    type?: "spike" | "dump";
    timestamp?: number;
    [key: string]: Json | undefined;
  };
}

/** Response from `GET /api/v1/markets/quakes`. */
export interface QuakesResponse {
  success: boolean;
  data: {
    type?: "FeatureCollection";
    features?: QuakeFeature[];
  };
  timestamp?: number;
}

// ── Exchange Infrastructure ───────────────────────────────────────────────────

/**
 * Every venue the unified exchange dispatcher supports.
 *
 * Source of truth: next-ttc `src/utils/exchange/tools/exchangeList.ts` (A→Z).
 * Note: `adrena`, `bullet`, `deepcoin`, `gmtrade`, `kraken`, `papertrade`, and
 * `phoenix` are newer than the published `openapi.yaml` enum — keep both in sync.
 */
export type ExchangeName =
  | "adrena" | "aevo" | "apex" | "ascendex" | "asterdex" | "binance" | "bingx"
  | "bitget" | "bitmart" | "bitmex" | "bitrue" | "blofin" | "bulktrade" | "bullet"
  | "bybit" | "coinbase" | "deepcoin" | "dydx" | "extended" | "flash" | "gmtrade"
  | "grvt" | "hyperliquid" | "kraken" | "kucoin" | "lighter" | "mexc" | "okx"
  | "orderly" | "ostium" | "pacifica" | "papertrade" | "paradex" | "phemex"
  | "phoenix" | "propr" | "reya" | "standx" | "variational" | "vest" | "woox";

/** Read-only methods dispatched via `POST /api/v1/exchanges`. */
export type ExchangeReadMethod =
  | "getTickers"
  | "getBestBidAsk"
  | "getPositions"
  | "getBalance"
  | "getOrders"
  | "getUserTradeHistory";

/** Trade / position methods accepted by `POST /api/v1/exchanges`. */
export type ExchangeActionMethod =
  | "placeMarketOrder"
  | "placeLimitOrder"
  | "placeStopOrder"
  | "cancelOrder"
  | "cancelAllOrders"
  | "closeAllPositions"
  | "setLeverage"
  | "setHedgeMode"
  | "getDepositAddress"
  | "createWithdrawal";

/** Exchange API credentials. */
export interface ExchangeCredentials {
  apiKey?: string;
  apiSecret?: string;
  passphrase?: string;
}

/** Parameters for {@link ExchangesResource.read} (sent as a `POST` body). */
export interface ExchangeReadParams extends ExchangeCredentials {
  /** Read method to dispatch. Required. */
  method: ExchangeReadMethod;
  /** Target venue. Required. */
  exchange: ExchangeName;
  /** Symbol, where the method needs one (e.g. `getBestBidAsk`). */
  symbol?: string;
}

/** Request body for {@link ExchangesResource.execute}. */
export interface ExchangeActionRequest {
  /** Target venue. */
  exchangeName: ExchangeName;
  /** Action to execute. */
  method: ExchangeActionMethod;
  /** Method-specific parameters (symbol, side, quantity, price, leverage, …). */
  params: Record<string, Json>;
  /** Exchange API credentials. */
  credentials: ExchangeCredentials;
}

/** Response shape shared by both exchange endpoints. */
export interface ExchangeResponse<T = Json> {
  success: boolean;
  data: T;
  exchange?: string;
  code?: number;
}

// ── Authentication / account ───────────────────────────────────────────────────

/** An Ed25519 keypair in Solana/Orderly format. */
export interface GeneratedSolanaKeypair {
  /** Base58 public key (the on-chain address). */
  publicKey: string;
  /** Hex of the 64-byte Solana secret key (`seed || publicKey`). */
  secretKeyHex: string;
}

/** A secp256k1 wallet in EVM/Ethereum format. */
export interface GeneratedEvmWallet {
  /** `0x` + 40 hex chars. */
  address: string;
  /** `0x` + 64 hex chars. */
  privateKey: string;
}

/** Options for {@link AuthResource.register}. */
export interface RegisterOptions {
  /** Account email. Omit to auto-generate a throwaway `<base64url>@d<days>.box`. */
  email?: string;
  /** 64-char hex passkey. Omit to generate a random one. **Save it — it cannot be recovered.** */
  passkey?: string;
}

/** Result of a successful {@link AuthResource.register}. */
export interface RegisterResult {
  success: true;
  /** Session token (24h expiry) — use as `authToken` for session auth. */
  authToken: string;
  /** Email the account was registered with. */
  email: string;
  /** Passkey for this account. **Persist securely — required for future logins.** */
  passkey: string;
  /** Solana public key registered as the account identifier (`ttc-public-key`). */
  publicKey: string;
  /** Derived apiKey that decrypts the wallet blobs (PBKDF2 of passkey+email). */
  apiKey: string;
  /** The four generated wallets, with plaintext secrets for the caller to store. */
  wallets: {
    solana: GeneratedSolanaKeypair;
    orderly: GeneratedSolanaKeypair;
    evm: GeneratedEvmWallet;
    evmSigning: GeneratedEvmWallet;
  };
  /** Ready-to-write `.env` variables (TTC_EMAIL, TTC_PASSKEY, TTC_AUTH_TOKEN, …). */
  env: Record<string, string>;
  /** Raw server response. */
  raw: unknown;
}

/** Parameters for {@link AuthResource.login}. */
export interface LoginParams {
  email: string;
  passkey: string;
}

/** Result of a successful {@link AuthResource.login}. */
export interface LoginResult {
  success: true;
  /** Fresh session token (24h expiry). */
  authToken: string;
  /** Public key tied to the account, when the server returns it. */
  publicKey?: string;
  /** Sanitized user record (no passkey hash). */
  user?: Record<string, Json>;
  /** Raw server response. */
  raw: unknown;
}
