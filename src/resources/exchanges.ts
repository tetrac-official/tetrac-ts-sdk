/**
 * Exchange Infrastructure — one unified endpoint for read + trade across 34
 * venues.
 *
 * WARNING: `execute()` places REAL orders with REAL funds on the target venue.
 * Always confirm parameters before calling it.
 *
 * Credentials may be passed inline per call (the `0.1.x` style) or resolved from
 * the client's {@link CredentialProvider}. Inline wins when both are present, so
 * a caller can always override the provider for one request.
 */

import type { CredentialProvider } from "../credentials/index.js";
import { hasCredentials } from "../credentials/index.js";
import { TtcConfigError } from "../errors.js";
import type { HttpClient } from "../http.js";
import {
  type Balance,
  type BestBidAsk,
  type OpenOrder,
  type Position,
  toBalances,
  toBestBidAsk,
  toOrders,
  toPositions,
} from "./normalize.js";
import type {
  ExchangeActionRequest,
  ExchangeCredentials,
  ExchangeName,
  ExchangeReadParams,
  ExchangeResponse,
  Json,
} from "../types.js";

export class ExchangesResource {
  constructor(
    private readonly http: HttpClient,
    private readonly credentials?: CredentialProvider,
  ) {}

  /**
   * Settle which credentials to send: inline if given, otherwise the provider.
   *
   * Throws rather than sending an empty `credentials` object, because the venue
   * adapters answer a blank key with an opaque signature failure — a clear error
   * naming the venue is far easier to act on than "invalid API-key".
   */
  private async resolveCredentials(
    exchange: ExchangeName,
    inline: ExchangeCredentials | undefined,
    caller: string,
  ): Promise<ExchangeCredentials> {
    if (hasCredentials(inline)) return inline!;

    if (!this.credentials) {
      throw new TtcConfigError(
        `${caller} needs credentials for "${exchange}". Pass \`apiKey\`/\`apiSecret\` inline, ` +
          "or construct the client with a `credentials` provider " +
          "(see @tetrac/sdk/credentials, /node, or /browser).",
      );
    }

    const resolved = await this.credentials.get(exchange);
    if (!hasCredentials(resolved)) {
      throw new TtcConfigError(
        `No credentials stored for "${exchange}". Add them to the configured provider, ` +
          "or pass `apiKey`/`apiSecret` inline for this call.",
      );
    }
    return resolved!;
  }

  /** Let a provider drop cached plaintext once the request is done. */
  private release(exchange: ExchangeName): void {
    this.credentials?.release?.(exchange);
  }

  /**
   * Read-only dispatcher: tickers, best bid/ask, positions, balance, orders,
   * trade history.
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
    const credentials = await this.resolveCredentials(
      exchange,
      { apiKey, apiSecret, passphrase },
      "exchanges.read",
    );

    try {
      return await this.http.request("POST", "/api/v1/exchanges", {
        body: {
          exchangeName: exchange,
          method,
          // Method-specific args go in `params`; `getBestBidAsk` et al. need a symbol.
          params: symbol !== undefined ? { symbol } : {},
          credentials,
        },
      });
    } finally {
      this.release(exchange);
    }
  }

  /**
   * Trading dispatcher: place/cancel orders, set leverage, close positions, etc.
   *
   * Executes REAL trades with REAL money. `body.params` is method-specific —
   * e.g. `placeMarketOrder` expects `{ symbol, side, quantity, reduceOnly? }`.
   * `POST /api/v1/exchanges`
   *
   * `credentials` may be omitted when the client has a provider configured.
   */
  async execute<T = Json>(
    body: Omit<ExchangeActionRequest, "credentials"> & { credentials?: ExchangeCredentials },
  ): Promise<ExchangeResponse<T>> {
    if (!body?.exchangeName) throw new TtcConfigError("exchanges.execute requires `exchangeName`.");
    if (!body?.method) throw new TtcConfigError("exchanges.execute requires `method`.");

    const credentials = await this.resolveCredentials(
      body.exchangeName,
      body.credentials,
      "exchanges.execute",
    );

    try {
      return await this.http.request("POST", "/api/v1/exchanges", {
        body: { ...body, credentials },
      });
    } finally {
      this.release(body.exchangeName);
    }
  }

  // ── Typed reads ─────────────────────────────────────────────────────────────
  //
  // Thin wrappers over `read()` that normalize the venue's payload into one
  // shape. Field names, nesting, and numeric encoding differ across all 34
  // adapters; without these every integrator writes the same ~180 lines, and the
  // reference app did. See `./normalize.ts` for the rules and the venue quirks
  // each one encodes.
  //
  // `read()` remains the escape hatch for anything these do not cover, and every
  // normalized record carries `raw`.

  /** Open positions. Flat positions (size 0) are omitted. */
  async getPositions(
    exchange: ExchangeName,
    credentials?: ExchangeCredentials,
  ): Promise<Position[]> {
    const res = await this.read({ method: "getPositions", exchange, ...credentials });
    return toPositions(res.data);
  }

  /** Collateral balances. Amounts stay strings — venues report precision a JS number cannot hold. */
  async getBalance(exchange: ExchangeName, credentials?: ExchangeCredentials): Promise<Balance[]> {
    const res = await this.read({ method: "getBalance", exchange, ...credentials });
    return toBalances(res.data);
  }

  /** Resting orders. */
  async getOrders(exchange: ExchangeName, credentials?: ExchangeCredentials): Promise<OpenOrder[]> {
    const res = await this.read({ method: "getOrders", exchange, ...credentials });
    return toOrders(res.data);
  }

  /** Top of book for one symbol. */
  async getBestBidAsk(
    exchange: ExchangeName,
    symbol: string,
    credentials?: ExchangeCredentials,
  ): Promise<BestBidAsk> {
    if (!symbol) throw new TtcConfigError("exchanges.getBestBidAsk requires a `symbol`.");
    const res = await this.read({ method: "getBestBidAsk", exchange, symbol, ...credentials });
    return toBestBidAsk(res.data);
  }
}
