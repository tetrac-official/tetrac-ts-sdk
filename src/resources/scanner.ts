/** Technical Analysis — the Tetracmulti-timeframe Gann-fan scanner. */

import { TtcConfigError } from "../errors.js";
import type { HttpClient } from "../http.js";
import type { ScannerParams, ScannerResponse } from "../types.js";

export class ScannerResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Run a multi-timeframe Gann-fan scan for one symbol and return a trade
   * signal (direction, entry, stop, up to three take-profits).
   * `GET /api/v1/markets/ttc-scanner`
   */
  async run(params: ScannerParams): Promise<ScannerResponse> {
    if (!params?.symbol) throw new TtcConfigError("scanner.run requires a `symbol`.");
    return this.http.request("GET", "/api/v1/markets/ttc-scanner", { query: params });
  }
}
