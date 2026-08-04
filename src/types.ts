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

/**
 * One venue's row in the cross-exchange volume snapshot.
 *
 * Note `totalVolume24h`, not `volume24h` — the latter is the per-symbol field
 * inside `markets`, and reading it here silently yields `undefined`.
 */
export interface VolumeSnapshotEntry {
  /** Adapter id, lowercase — `binance`, `hyperliquid`. Matches the `exchange` filter. */
  exchange?: string;
  /** Display name, e.g. `Hyperliquid`. */
  displayName?: string;
  /** Chain or venue class the adapter reports. */
  chain?: string;
  /** 24h notional across the venue's markets, in USD. */
  totalVolume24h?: number;
  /** Open interest in USD; 0 for spot-only venues. */
  totalOpenInterest?: number;
  /** Total value locked — DEXes only. */
  tvl?: number;
  /** Per-symbol rows: `{ symbol, price, volume24h, openInterest?, fundingRate? }`. */
  markets?: Json;
  /** `error` means this one adapter failed; the other rows are still good. */
  status?: "success" | "error" | "loading";
  timestamp?: number;
  [key: string]: Json | undefined;
}

/** Response from `GET /api/v1/markets/volume-snapshot`. */
export interface VolumeSnapshotResponse {
  success: boolean;
  data: VolumeSnapshotEntry[];
  cached?: boolean;
  timestamp?: number;
}

/** A single day of DEX swap volume. One entry per UTC day, 30 days retained. */
export interface SwapVolumeEntry {
  /** `YYYY-MM-DD`, UTC. */
  date?: string;
  /** That day's peak aggregate 24h volume, in USD. */
  volume?: number;
  /** When the entry was last written. */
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
/** The venues this SDK version knows about, for editor autocomplete. */
export type KnownExchangeName =
  | "adrena" | "aevo" | "apex" | "ascendex" | "asterdex" | "binance" | "bingx"
  | "bitget" | "bitmart" | "bitmex" | "bitrue" | "blofin" | "bulktrade" | "bullet"
  | "bybit" | "coinbase" | "deepcoin" | "doji" | "dydx" | "edgex" | "evedex"
  | "extended" | "flash" | "gmtrade" | "grvt" | "hyperliquid" | "kraken"
  | "kucoin" | "lighter" | "mexc" | "okx" | "orderly" | "ostium" | "pacifica"
  | "papertrade" | "paradex" | "phemex" | "phoenix" | "propr" | "reya"
  | "standx" | "variational" | "vest" | "woox" | "xbtfx";

/**
 * Target venue.
 *
 * Open, not a closed union: the id is only ever a string on the wire, and the
 * live API dispatches venues faster than this package publishes. A closed union
 * meant integrators either dropped a working venue or cast around the type —
 * `tetrac-mvp` carried `const venue = (id: VenueId) => id as ExchangeName` for
 * exactly that reason, which silences real typos too.
 *
 * `(string & {})` keeps autocomplete for {@link KnownExchangeName} while still
 * accepting any other string, so a new venue works the day the API ships it.
 */
// eslint-disable-next-line @typescript-eslint/ban-types
export type ExchangeName = KnownExchangeName | (string & {});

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
//
// Register / login payload types used to live here, alongside an `AuthResource`
// that posted the pre-`login-sdk` shape (`pubKey` + `hashedPasskey`) and got
// `400 publicKey required` from production. Account auth belongs to
// `@tetrac/login-sdk`; this SDK consumes the `authToken` + `publicKey` it mints.
//
// The wallet shapes those types referenced moved with their only producers, to
// `@tetrac/sdk/crypto` (`GeneratedSolanaKeypair`, `GeneratedEvmWallet`).
