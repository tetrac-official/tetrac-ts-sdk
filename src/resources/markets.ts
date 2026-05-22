/** Market Data endpoints — tickers, funding, OI, listings, volume. */

import type { HttpClient } from "../http.js";
import type {
  FundingRatesResponse,
  HybridTickersParams,
  HybridTickersResponse,
  ListingsResponse,
  OpenInterestResponse,
  SwapVolumeResponse,
  Ticker,
  VolumeSnapshotResponse,
} from "../types.js";

export class MarketsResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Multi-exchange unified tickers (spot + perp) across 30+ venues.
   * `GET /api/v1/markets/hybrid-tickers`
   */
  hybridTickers(params: HybridTickersParams = {}): Promise<HybridTickersResponse> {
    return this.http.request("GET", "/api/v1/markets/hybrid-tickers", { query: params });
  }

  /**
   * Live perpetual funding rates across major CEX perp venues.
   * `GET /api/v1/markets/funding-rates`
   */
  fundingRates(params: { symbol?: string } = {}): Promise<FundingRatesResponse> {
    return this.http.request("GET", "/api/v1/markets/funding-rates", { query: params });
  }

  /**
   * Latest open-interest snapshot for Binance crypto perpetuals.
   * `GET /api/v1/markets/open-interest`
   */
  openInterest(): Promise<OpenInterestResponse> {
    return this.http.request("GET", "/api/v1/markets/open-interest");
  }

  /**
   * Newly listed tokens, diffed against a rolling 24h known-symbols set.
   * `GET /api/v1/markets/listings`
   */
  listings(): Promise<ListingsResponse> {
    return this.http.request("GET", "/api/v1/markets/listings");
  }

  /**
   * Submit your own ticker set to diff against the same known-symbols set.
   * `POST /api/v1/markets/listings`
   */
  submitListings(tickers: Ticker[]): Promise<ListingsResponse> {
    return this.http.request("POST", "/api/v1/markets/listings", { body: { tickers } });
  }

  /**
   * Cross-exchange 24h volume comparison.
   * `GET /api/v1/markets/volume-snapshot`
   */
  volumeSnapshot(params: { exchange?: string } = {}): Promise<VolumeSnapshotResponse> {
    return this.http.request("GET", "/api/v1/markets/volume-snapshot", { query: params });
  }

  /**
   * Historical daily DEX swap volume.
   * `GET /api/v1/markets/swap-volume`
   */
  swapVolume(): Promise<SwapVolumeResponse> {
    return this.http.request("GET", "/api/v1/markets/swap-volume");
  }
}
