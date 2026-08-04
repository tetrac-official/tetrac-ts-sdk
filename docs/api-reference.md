# API reference

The client groups endpoints into four resources. (Account auth is not one of
them — see [authentication.md](./authentication.md#getting-an-account).)

Every method returns a typed promise and throws a [`TtcError`](./errors.md)
subclass on failure. Unknown fields on any response are passed through untouched
rather than stripped, so a server-side addition is readable before an SDK release
names it.

## `ttc.markets` — Market Data

| Method | Endpoint | Description |
| --- | --- | --- |
| `hybridTickers(params?)` | `GET /api/v1/markets/hybrid-tickers` | Unified spot + perp tickers across 30+ venues |
| `fundingRates(params?)` | `GET /api/v1/markets/funding-rates` | Perpetual funding rates |
| `openInterest()` | `GET /api/v1/markets/open-interest` | Open-interest snapshot |
| `listings()` | `GET /api/v1/markets/listings` | New token listings (24h delta) |
| `submitListings(tickers)` | `POST /api/v1/markets/listings` | Diff your own ticker set |
| `volumeSnapshot(params?)` | `GET /api/v1/markets/volume-snapshot` | Cross-exchange 24h volume |
| `swapVolume()` | `GET /api/v1/markets/swap-volume` | Historical DEX swap volume |

```ts
// Top gainers on Binance with at least $10M of 24h volume.
const tickers = await ttc.markets.hybridTickers({
  exchange: "binance",
  minimumVolume: 10_000_000,
  up: 5,
});
```

`volumeSnapshot()` returns one row per venue adapter — `totalVolume24h`,
`totalOpenInterest`, optional `tvl`, and a `markets` array of per-symbol detail.
A row with `status: "error"` means that one adapter failed while the rest of the
response is good; filter those out before totaling. The server caches for 60s and
tells you which you got via `cached`.

`swapVolume()` returns the accumulated daily series (one entry per UTC day, 30
retained). An empty array is a valid response, and days advance only as the
series is written, so read `data.length` as "days recorded", not "days elapsed".

Worked examples: [volume-snapshot.ts](../examples/volume-snapshot.ts),
[swap-volume.ts](../examples/swap-volume.ts).

## `ttc.scanner` — Technical Analysis

| Method | Endpoint | Description |
| --- | --- | --- |
| `run(params)` | `GET /api/v1/markets/ttc-scanner` | Multi-timeframe Quadrant scan → trade signal |

```ts
const { data } = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "1h", bars: 1000 });
// data.signal: { direction, strength, confidence, entry, stopLoss, takeProfit1..3, riskRewardRatio }
```

`direction` is `LONG`, `SHORT`, or `NEUTRAL`; `confidence` is `HIGH`/`MEDIUM`/
`LOW`. Gate on both before acting — see
[scanner-signal.ts](../examples/scanner-signal.ts), which sizes the resulting
order against a real balance.

## `ttc.intelligence` — Market Intelligence

| Method | Endpoint | Description |
| --- | --- | --- |
| `news()` | `GET /api/v1/markets/news` | Market-impact news feed |
| `insights(params)` | `GET /api/v1/markets/insights` | AI analysis + similar tickers |
| `calendar(params?)` | `GET /api/v1/markets/calendar` | Crypto + macro economic calendar |
| `quakes()` | `GET /api/v1/markets/quakes` | GeoJSON market-quake events |

## `ttc.exchanges` — Exchange Infrastructure

One unified interface to **34 venues**. Needs exchange API keys — inline or from
a provider ([credentials.md](./credentials.md)).

### Typed reads

Venue adapters disagree on everything — a balance is `balance` or `total` or
`equity`, a price is `1.5` or `"1.5"` or `null`, an array is `data` or
`data.positions`. These four wrappers normalize that into one shape, so you don't
write the ~180 lines every integrator otherwise writes:

| Method | Returns |
| --- | --- |
| `getPositions(exchange, credentials?)` | `Position[]` — flat positions omitted, side inferred from the sign of size when the venue omits a label |
| `getBalance(exchange, credentials?)` | `Balance[]` — amounts stay strings, since venues report precision a JS number cannot hold |
| `getOrders(exchange, credentials?)` | `OpenOrder[]` |
| `getBestBidAsk(exchange, symbol, credentials?)` | `BestBidAsk` — handles the nested, flat, and Binance-style book shapes |

```ts
const positions = await ttc.exchanges.getPositions("hyperliquid");
for (const p of positions) {
  console.log(p.symbol, p.direction, p.size, p.pnl);
}
```

Every normalized record carries `raw` — the venue's untouched row — so an
unexpected shape degrades to "the typed fields are empty, look at `raw`" rather
than to data loss. Unparseable numbers become `0`, never `NaN`; missing strings
become `""`, never the literal text `[object Object]`; and display placeholders
are your choice, not the SDK's.

### Raw dispatch

For anything the typed reads don't cover, `read()` and `execute()` reach the
dispatcher directly:

```ts
// With a credentials provider configured, keys are resolved per call.
const positions = await ttc.exchanges.read({ method: "getPositions", exchange: "binance" });

// Or pass them inline — this always wins over the provider.
const balance = await ttc.exchanges.read({
  method: "getBalance",
  exchange: "binance",
  apiKey: "…", apiSecret: "…",
});

// Trade — ⚠️ places a REAL order with REAL funds
const res = await ttc.exchanges.execute({
  exchangeName: "binance",
  method: "placeMarketOrder",
  params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
});
```

There is no paper-trading or dry-run toggle. `execute()` sends a real order to a
real venue; guard it in your own code.

### Venue names are an open union

`ExchangeName` is **open** — `KnownExchangeName | (string & {})`. You get
autocomplete for the venues this release knows about, and any newer venue the
live API dispatches still typechecks, so a venue does not have to wait for an SDK
release to be usable.

When neither inline credentials nor a provider can supply keys for a venue, the
call fails with a `TtcConfigError` naming that venue — rather than sending an
empty key and getting an opaque signature error back from the exchange.

## Related

- [errors.md](./errors.md) — what each failure mode throws
- [configuration.md](./configuration.md) — timeouts, base URL, custom `fetch`
