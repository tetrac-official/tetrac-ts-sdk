/**
 * Exchange Infrastructure — one unified endpoint for read + trade across 34
 * venues.
 *
 * WARNING: `execute()` places REAL orders with REAL funds on the target venue.
 * Always confirm parameters before calling it.
 */

import { TtcConfigError } from "../errors.js";
import type { HttpClient } from "../http.js";
import type {
  ExchangeActionRequest,
  ExchangeReadParams,
  ExchangeResponse,
  Json,
} from "../types.js";

export class ExchangesResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Read-only dispatcher: tickers, best bid/ask, positions, balance, orders,
   * trade history. Account-data methods require `apiKey`/`apiSecret`/`passphrase`.
   *
   * `POST /api/v1/exchanges` — `GET` on this route is discovery-only (it returns
   * the supported-exchanges/methods catalog and is unauthenticated); every
   * authenticated read must be a `POST` with the `{ exchangeName, method,
   * params, credentials }` envelope, same as {@link execute}.
   */
  async read<T = Json>(params: ExchangeReadParams): Promise<ExchangeResponse<T>> {
    if (!params?.method) throw new TtcConfigError("exchanges.read requires a `method`.");
    if (!params?.exchange) throw new TtcConfigError("exchanges.read requires an `exchange`.");
    const { method, exchange, symbol, apiKey, apiSecret, passphrase } = params;
    const body = {
      exchangeName: exchange,
      method,
      // Method-specific args go in `params`; `getBestBidAsk` et al. need a symbol.
      params: symbol !== undefined ? { symbol } : {},
      credentials: { apiKey, apiSecret, passphrase },
    };
    return this.http.request("POST", "/api/v1/exchanges", { body });
  }

  /**
   * Trading dispatcher: place/cancel orders, set leverage, close positions, etc.
   *
   * Executes REAL trades with REAL money. `body.params` is method-specific —
   * e.g. `placeMarketOrder` expects `{ symbol, side, quantity, reduceOnly? }`.
   * `POST /api/v1/exchanges`
   */
  async execute<T = Json>(body: ExchangeActionRequest): Promise<ExchangeResponse<T>> {
    if (!body?.exchangeName) throw new TtcConfigError("exchanges.execute requires `exchangeName`.");
    if (!body?.method) throw new TtcConfigError("exchanges.execute requires `method`.");
    if (!body?.credentials) throw new TtcConfigError("exchanges.execute requires `credentials`.");
    return this.http.request("POST", "/api/v1/exchanges", { body });
  }
}
