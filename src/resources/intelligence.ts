/** Market Intelligence — news, AI insights, economic calendar, market quakes. */

import { TtcConfigError } from "../errors.js";
import type { HttpClient } from "../http.js";
import type {
  CalendarParams,
  CalendarResponse,
  InsightsParams,
  InsightsResponse,
  NewsResponse,
  QuakesResponse,
} from "../types.js";

export class IntelligenceResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Market-impact crypto + macro news feed.
   * `GET /api/v1/markets/news`
   */
  news(): Promise<NewsResponse> {
    return this.http.request("GET", "/api/v1/markets/news");
  }

  /**
   * Vector-similarity ticker search plus an LLM-generated market analysis.
   * `GET /api/v1/markets/insights`
   */
  async insights(params: InsightsParams): Promise<InsightsResponse> {
    if (!params?.query) throw new TtcConfigError("insights requires a `query`.");
    return this.http.request("GET", "/api/v1/markets/insights", { query: params });
  }

  /**
   * Filtered crypto + macro economic calendar.
   * `GET /api/v1/markets/calendar`
   */
  calendar(params: CalendarParams = {}): Promise<CalendarResponse> {
    return this.http.request("GET", "/api/v1/markets/calendar", { query: params });
  }

  /**
   * GeoJSON feed of "market quake" events (abnormal volume + price spikes).
   * `GET /api/v1/markets/quakes`
   */
  quakes(): Promise<QuakesResponse> {
    return this.http.request("GET", "/api/v1/markets/quakes");
  }
}
