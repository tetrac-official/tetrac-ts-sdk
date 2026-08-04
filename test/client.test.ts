import { describe, expect, it, vi } from "vitest";
import {
  TtcAuthError,
  TtcClient,
  TtcConfigError,
  TtcPaymentRequiredError,
  TtcRateLimitError,
  TtcApiError,
  type FetchLike,
} from "../src/index.js";

/** Build a client with a stub fetch that records the last call and returns a canned response. */
function harness(
  responder: (url: string, init?: RequestInit) => { status?: number; body?: unknown; headers?: Record<string, string> },
) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const { status = 200, body = { success: true, data: [] }, headers = {} } = responder(url, init);
    return new Response(body === undefined ? "" : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    });
  };
  return { calls, fetchImpl };
}

describe("request building", () => {
  it("builds the URL, drops undefined query params, and keeps the rest", async () => {
    const { calls, fetchImpl } = harness(() => ({ body: { success: true, data: [] } }));
    const ttc = new TtcClient({ authToken: "tok", publicKey: "pk", fetch: fetchImpl });

    await ttc.markets.hybridTickers({ exchange: "binance", minimumVolume: 1_000_000, symbol: undefined });

    const url = new URL(calls[0]!.url);
    // `www.`, deliberately: the apex 308-redirects to it, and browsers do not
    // follow redirects on a CORS preflight, so an apex default breaks every
    // cross-origin request. See DEFAULT_BASE_URL.
    expect(url.origin + url.pathname).toBe("https://www.tetrac.xyz/api/v1/markets/hybrid-tickers");
    expect(url.searchParams.get("exchange")).toBe("binance");
    expect(url.searchParams.get("minimumVolume")).toBe("1000000");
    expect(url.searchParams.has("symbol")).toBe(false);
  });

  it("attaches session auth headers", async () => {
    const { calls, fetchImpl } = harness(() => ({ body: { success: true, items: [] } }));
    const ttc = new TtcClient({ authToken: "tok123", publicKey: "pubkey456", fetch: fetchImpl });

    await ttc.intelligence.news();

    const headers = new Headers(calls[0]!.init!.headers);
    expect(headers.get("ttc-auth-token")).toBe("tok123");
    expect(headers.get("ttc-public-key")).toBe("pubkey456");
  });

  it("serializes a JSON body for POST requests", async () => {
    const { calls, fetchImpl } = harness(() => ({ body: { success: true, exchange: "binance", code: 0, data: {} } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });

    await ttc.exchanges.execute({
      exchangeName: "binance",
      method: "placeMarketOrder",
      params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
      credentials: { apiKey: "k", apiSecret: "s" },
    });

    const { init } = calls[0]!;
    expect(init!.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toMatchObject({
      exchangeName: "binance",
      method: "placeMarketOrder",
      params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
    });
    expect(new Headers(init!.headers).get("content-type")).toBe("application/json");
  });

  it("sends exchanges.read as a POST with the action envelope", async () => {
    const { calls, fetchImpl } = harness(() => ({ body: { success: true, exchange: "binance", code: 0, data: [] } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });

    await ttc.exchanges.read({
      method: "getBestBidAsk",
      exchange: "binance",
      symbol: "BTCUSDT",
      apiKey: "k",
      apiSecret: "s",
    });

    const { url, init } = calls[0]!;
    // GET on this route is discovery-only; authenticated reads must POST.
    expect(init!.method).toBe("POST");
    expect(new URL(url).pathname).toBe("/api/v1/exchanges");
    expect(JSON.parse(init!.body as string)).toEqual({
      exchangeName: "binance",
      method: "getBestBidAsk",
      params: { symbol: "BTCUSDT" },
      credentials: { apiKey: "k", apiSecret: "s" },
    });
  });

  it("omits params.symbol for exchanges.read methods that take none", async () => {
    const { calls, fetchImpl } = harness(() => ({ body: { success: true, data: [] } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });

    await ttc.exchanges.read({ method: "getBalance", exchange: "binance", apiKey: "k", apiSecret: "s" });

    expect(JSON.parse(calls[0]!.init!.body as string).params).toEqual({});
  });

  it("surfaces the x402 receipt header", async () => {
    const onReceipt = vi.fn();
    const { fetchImpl } = harness(() => ({ body: { success: true, data: [] }, headers: { "x-x402-receipt": "receipt-abc" } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl, onReceipt });

    await ttc.markets.fundingRates();
    expect(onReceipt).toHaveBeenCalledWith("receipt-abc");
  });
});

describe("error mapping", () => {
  const cases: Array<[number, unknown]> = [
    [401, TtcAuthError],
    [402, TtcPaymentRequiredError],
    [429, TtcRateLimitError],
    [500, TtcApiError],
  ];

  for (const [status, ctor] of cases) {
    it(`maps HTTP ${status} to the right error class`, async () => {
      const { fetchImpl } = harness(() => ({ status, body: { error: `boom ${status}`, code: status } }));
      const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });

      await expect(ttc.markets.openInterest()).rejects.toBeInstanceOf(ctor as never);
      await ttc.markets.openInterest().catch((e) => {
        expect((e as TtcApiError).status).toBe(status);
        expect((e as TtcApiError).message).toBe(`boom ${status}`);
      });
    });
  }
});

describe("client validation", () => {
  it("requires both halves of session auth", () => {
    expect(() => new TtcClient({ authToken: "only-token", fetch: (async () => new Response()) as FetchLike }))
      .toThrow(TtcConfigError);
  });

  it("rejects scanner.run without a symbol", async () => {
    const { fetchImpl } = harness(() => ({ body: { success: true, data: {} } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });
    // @ts-expect-error symbol is required
    await expect(ttc.scanner.run({})).rejects.toBeInstanceOf(TtcConfigError);
  });

  it("rejects exchanges.read without method/exchange", async () => {
    const { fetchImpl } = harness(() => ({ body: { success: true, data: {} } }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });
    // @ts-expect-error method and exchange are required
    await expect(ttc.exchanges.read({})).rejects.toBeInstanceOf(TtcConfigError);
  });
});

/**
 * The transport must invoke `fetch` as a plain function, not as a method.
 *
 * `this.options.fetch(...)` sets `this` to the options object. Node's undici is
 * not brand-checked so it works there, but the browser's native `fetch` throws
 * `TypeError: Illegal invocation` — which made the SDK unusable in a client
 * bundle unless the integrator passed a wrapper. `tetrac-mvp` shipped
 * `fetch: (input, init) => globalThis.fetch(input, init)` solely for this.
 *
 * Asserted with a brand-checked stub, because a plain function in Node cannot
 * reproduce the failure.
 */
describe("fetch is called unbound (browser `Illegal invocation` regression)", () => {
  it("does not set `this` on the fetch implementation", async () => {
    let receiver: unknown = "never called";
    const brandChecked: FetchLike = function (this: unknown) {
      receiver = this;
      if (this !== undefined) throw new TypeError("Illegal invocation");
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: [] }), {
          headers: { "content-type": "application/json" },
        }),
      );
    };

    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: brandChecked });
    await expect(ttc.markets.openInterest()).resolves.toBeDefined();
    expect(receiver).toBeUndefined();
  });
});

/**
 * `TtcApiError.detail` — the venue's own message, which is the actionable half.
 *
 * The exchange dispatcher nests a venue's complaint under `error.error` while the
 * outer message stays generic, so integrators were all writing the same dig.
 */
describe("TtcApiError.detail", () => {
  const errorFrom = async (body: unknown, status = 400) => {
    const { fetchImpl } = harness(() => ({ status, body }));
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl });
    return ttc.markets.openInterest().then(
      () => undefined,
      (e: unknown) => e as TtcApiError,
    );
  };

  it("digs the venue message out of a nested envelope", async () => {
    const err = await errorFrom({ error: { error: "API-key format invalid" } });
    expect(err?.detail).toBe("API-key format invalid");
  });

  it("falls back through error → message", async () => {
    expect((await errorFrom({ error: "flat error" }))?.detail).toBe("flat error");
    expect((await errorFrom({ message: "only a message" }))?.detail).toBe("only a message");
  });

  it("is undefined when the API explained nothing", async () => {
    expect((await errorFrom({ success: false }))?.detail).toBeUndefined();
    expect((await errorFrom(undefined, 500))?.detail).toBeUndefined();
  });

  it("does not spin on a cyclic body", async () => {
    // Not reachable through JSON.parse, but `body` is typed `unknown` and the
    // getter is public — a caller can construct one directly.
    const cyclic: Record<string, unknown> = {};
    cyclic.error = cyclic;
    expect(new TtcApiError("x", 400, undefined, cyclic).detail).toBeUndefined();
  });
});
