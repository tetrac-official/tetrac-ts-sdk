/**
 * Credential providers — the abstraction that lets one piece of trading code run
 * against `.env` in a local agent and against an encrypted on-device vault in a
 * browser, changing only the client constructor.
 *
 * The vault itself needs IndexedDB and is exercised in `test/vault.test.ts`
 * under jsdom; this file covers the isomorphic providers, the env provider, and
 * the resolution rules where they meet `ttc.exchanges`.
 */

import { describe, expect, it } from "vitest";
import { MemoryCredentials, TtcClient, TtcConfigError, staticCredentials, type FetchLike } from "../src/index.js";
import { EnvCredentials, resolveBaseUrlFromEnv } from "../src/node/index.js";

const CREDS = { apiKey: "key-1", apiSecret: "secret-1" };

/** A client whose fetch records the outgoing request bodies. */
function harness(provider?: ConstructorParameters<typeof TtcClient>[0]["credentials"]) {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(init!.body as string));
    return new Response(JSON.stringify({ success: true, data: [] }), {
      headers: { "content-type": "application/json" },
    });
  };
  const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl, credentials: provider });
  return { ttc, bodies };
}

describe("staticCredentials", () => {
  it("resolves a configured venue and returns null for others", async () => {
    const provider = staticCredentials({ binance: CREDS });
    await expect(provider.get("binance")).resolves.toEqual(CREDS);
    await expect(provider.get("okx")).resolves.toBeNull();
  });

  it("snapshots the map, so later mutation of the caller's object is ignored", async () => {
    const source = { binance: { ...CREDS } };
    const provider = staticCredentials(source);
    delete (source as Record<string, unknown>).binance;
    await expect(provider.get("binance")).resolves.toEqual(CREDS);
  });
});

describe("MemoryCredentials", () => {
  it("stores, lists, and forgets", async () => {
    const memory = new MemoryCredentials();
    expect(memory.list()).toEqual([]);

    memory.set("binance", CREDS);
    await expect(memory.get("binance")).resolves.toEqual(CREDS);
    expect(memory.list()).toEqual(["binance"]);

    expect(memory.delete("binance")).toBe(true);
    expect(memory.delete("binance")).toBe(false);
    await expect(memory.get("binance")).resolves.toBeNull();
  });

  it("accepts an initial map and clears wholesale", async () => {
    const memory = new MemoryCredentials({ binance: CREDS, okx: CREDS });
    expect(memory.list().sort()).toEqual(["binance", "okx"]);
    memory.clear();
    expect(memory.list()).toEqual([]);
  });
});

describe("EnvCredentials", () => {
  it("reads {VENUE}_API_KEY / _API_SECRET", async () => {
    const env = new EnvCredentials({ BINANCE_API_KEY: "k", BINANCE_API_SECRET: "s" });
    await expect(env.get("binance")).resolves.toEqual({ apiKey: "k", apiSecret: "s" });
  });

  it("includes a passphrase only when the venue has one set", async () => {
    const withPass = new EnvCredentials({ OKX_API_KEY: "k", OKX_API_SECRET: "s", OKX_API_PASSPHRASE: "p" });
    await expect(withPass.get("okx")).resolves.toEqual({ apiKey: "k", apiSecret: "s", passphrase: "p" });

    // A blank passphrase must be omitted, not sent as "" — several venue adapters
    // reject an empty third slot outright.
    const blank = new EnvCredentials({ OKX_API_KEY: "k", OKX_API_SECRET: "s", OKX_API_PASSPHRASE: "  " });
    await expect(blank.get("okx")).resolves.toEqual({ apiKey: "k", apiSecret: "s" });
  });

  it("returns null when either half is missing or blank", async () => {
    await expect(new EnvCredentials({ BINANCE_API_KEY: "k" }).get("binance")).resolves.toBeNull();
    await expect(
      new EnvCredentials({ BINANCE_API_KEY: "k", BINANCE_API_SECRET: "   " }).get("binance"),
    ).resolves.toBeNull();
    await expect(new EnvCredentials({}).get("binance")).resolves.toBeNull();
  });

  it("re-reads the environment per call, so a rotated key needs no restart", async () => {
    const env: Record<string, string | undefined> = { BINANCE_API_KEY: "old", BINANCE_API_SECRET: "s" };
    const provider = new EnvCredentials(env);
    await expect(provider.get("binance")).resolves.toMatchObject({ apiKey: "old" });
    env.BINANCE_API_KEY = "rotated";
    await expect(provider.get("binance")).resolves.toMatchObject({ apiKey: "rotated" });
  });

  it("lists only venues with both halves present", () => {
    const provider = new EnvCredentials({
      BINANCE_API_KEY: "k",
      BINANCE_API_SECRET: "s",
      OKX_API_KEY: "k", // no secret — incomplete
      KRAKEN_API_KEY: "k",
      KRAKEN_API_SECRET: "s",
      UNRELATED_VAR: "x",
    });
    expect(provider.list()).toEqual(["binance", "kraken"]);
  });
});

describe("resolveBaseUrlFromEnv", () => {
  it("defaults to production and strips trailing slashes", () => {
    expect(resolveBaseUrlFromEnv({})).toBe("https://www.tetrac.xyz");
    expect(resolveBaseUrlFromEnv({ TTC_BASE_URL: "http://localhost:3000/" })).toBe("http://localhost:3000");
    expect(resolveBaseUrlFromEnv({ TTC_BASE_URL: "  http://localhost:3000//  " })).toBe("http://localhost:3000");
  });
});

describe("credential resolution in ttc.exchanges", () => {
  it("uses the provider when nothing is passed inline", async () => {
    const { ttc, bodies } = harness(staticCredentials({ binance: CREDS }));
    await ttc.exchanges.read({ method: "getBalance", exchange: "binance" });
    expect(bodies[0]!.credentials).toEqual(CREDS);
  });

  it("lets inline credentials override the provider", async () => {
    const { ttc, bodies } = harness(staticCredentials({ binance: CREDS }));
    await ttc.exchanges.read({
      method: "getBalance",
      exchange: "binance",
      apiKey: "inline-key",
      apiSecret: "inline-secret",
    });
    expect(bodies[0]!.credentials).toMatchObject({ apiKey: "inline-key", apiSecret: "inline-secret" });
  });

  it("resolves credentials for execute() too", async () => {
    const { ttc, bodies } = harness(staticCredentials({ binance: CREDS }));
    await ttc.exchanges.execute({
      exchangeName: "binance",
      method: "placeMarketOrder",
      params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
    });
    expect(bodies[0]!.credentials).toEqual(CREDS);
  });

  /**
   * The failure mode this replaces: `0.1.x` sent `credentials: { apiKey:
   * undefined, ... }` and the venue answered with an opaque signature error.
   * Naming the venue up front is the difference between a two-minute fix and an
   * afternoon.
   */
  it("fails with a message naming the venue when the provider has nothing", async () => {
    const { ttc } = harness(new MemoryCredentials());
    await expect(
      ttc.exchanges.read({ method: "getBalance", exchange: "hyperliquid" }),
    ).rejects.toThrow(/No credentials stored for "hyperliquid"/);
  });

  it("fails with a message when no provider is configured at all", async () => {
    const { ttc } = harness();
    await expect(ttc.exchanges.read({ method: "getBalance", exchange: "binance" })).rejects.toThrow(
      TtcConfigError,
    );
    // Points at both escapes: inline credentials, or a provider.
    await expect(ttc.exchanges.read({ method: "getBalance", exchange: "binance" })).rejects.toThrow(
      /Pass `apiKey`.*inline, or construct the client with a `credentials` provider/s,
    );
  });

  it("calls release() after the request, including when it throws", async () => {
    const released: string[] = [];
    const provider = {
      get: async () => CREDS,
      release: (exchange: string) => void released.push(exchange),
    };

    const failing: FetchLike = async () =>
      new Response(JSON.stringify({ error: "nope" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: failing, credentials: provider });

    await expect(ttc.exchanges.read({ method: "getBalance", exchange: "binance" })).rejects.toThrow();
    expect(released).toEqual(["binance"]);
  });
});

/**
 * Typed exchange reads — the wrappers that replace an integrator's own
 * normalizers. Shape-level behaviour is covered in `test/normalize.test.ts`;
 * this asserts the plumbing: right method dispatched, credentials resolved,
 * normalized result returned.
 */
describe("typed exchange reads", () => {
  const respond = (data: unknown) => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: FetchLike = async (_url, init) => {
      bodies.push(JSON.parse(init!.body as string));
      return new Response(JSON.stringify({ success: true, data }), {
        headers: { "content-type": "application/json" },
      });
    };
    const ttc = new TtcClient({
      authToken: "t",
      publicKey: "p",
      fetch: fetchImpl,
      credentials: staticCredentials({ binance: CREDS }),
    });
    return { ttc, bodies };
  };

  it("getPositions dispatches getPositions and normalizes", async () => {
    const { ttc, bodies } = respond({ positions: [{ symbol: "BTCUSDT", positionAmt: "-0.5" }] });
    const positions = await ttc.exchanges.getPositions("binance");
    expect(bodies[0]).toMatchObject({ method: "getPositions", exchangeName: "binance", credentials: CREDS });
    expect(positions).toEqual([expect.objectContaining({ symbol: "BTCUSDT", direction: "short", size: 0.5 })]);
  });

  it("getBalance dispatches getBalance and normalizes", async () => {
    const { ttc, bodies } = respond([{ asset: "USDT", balance: "1000", available: "900" }]);
    const balances = await ttc.exchanges.getBalance("binance");
    expect(bodies[0]).toMatchObject({ method: "getBalance" });
    expect(balances).toEqual([expect.objectContaining({ asset: "USDT", balance: "1000" })]);
  });

  it("getOrders dispatches getOrders and normalizes", async () => {
    const { ttc, bodies } = respond({ orders: [{ orderId: 7, symbol: "BTCUSDT", side: "SELL" }] });
    const orders = await ttc.exchanges.getOrders("binance");
    expect(bodies[0]).toMatchObject({ method: "getOrders" });
    expect(orders).toEqual([expect.objectContaining({ id: "7", side: "sell" })]);
  });

  it("getBestBidAsk sends the symbol and returns a mid", async () => {
    const { ttc, bodies } = respond({ bestBid: { price: "100", quantity: "1" }, bestAsk: { price: "102", quantity: "1" } });
    const book = await ttc.exchanges.getBestBidAsk("binance", "BTCUSDT");
    expect(bodies[0]).toMatchObject({ method: "getBestBidAsk", params: { symbol: "BTCUSDT" } });
    expect(book).toMatchObject({ bid: 100, ask: 102, mid: 101 });
  });

  it("getBestBidAsk rejects an empty symbol before hitting the network", async () => {
    const { ttc, bodies } = respond({});
    await expect(ttc.exchanges.getBestBidAsk("binance", "")).rejects.toThrow(TtcConfigError);
    expect(bodies).toHaveLength(0);
  });

  it("accepts inline credentials, overriding the provider", async () => {
    const { ttc, bodies } = respond([]);
    await ttc.exchanges.getBalance("binance", { apiKey: "inline", apiSecret: "s2" });
    expect(bodies[0]!.credentials).toMatchObject({ apiKey: "inline", apiSecret: "s2" });
  });
});
