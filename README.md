# @tetrac/sdk

TypeScript SDK for the **TetracTrading API** (`https://tetrac.xyz`) — multi-exchange
market data, the Tetractechnical scanner, market intelligence, and trade
execution across 30+ CEXs and DEXs, with built-in **Solana x402 micropayment**
auth.

- ✅ Fully typed, tree-shakeable, ESM + CommonJS
- ✅ Zero config session auth **or** pay-per-call x402 (built-in Solana signing)
- ✅ Typed errors, request timeouts, and isomorphic `fetch` (Node 18+ / browser)

## Install

```bash
npm install @tetrac/sdk
# peer runtime deps are bundled: @solana/web3.js, @solana/spl-token
```

> Requires Node 18+ (for global `fetch`) or a `fetch` polyfill.

## Environment

Copy the template and fill in your credentials:

```bash
cp .env.sample .env
```

`.env` is gitignored — never commit real keys. The snippets below read these
variables:

| Variable | Used by | Description |
| --- | --- | --- |
| `TTC_TOKEN` | session auth | Tetracsession token (`ttc-auth-token`, 24h expiry) |
| `TTC_PUBKEY` | session auth | Solana public key tied to the session |
| `SOLANA_SECRET_KEY` | x402 auth | Funding wallet secret key (base58 or `number[]`) — **keep secret** |
| `SOLANA_RPC` | x402 auth | Solana mainnet RPC endpoint |
| `{EXCHANGE}_API_KEY` / `_API_SECRET` / `_API_PASSPHRASE` | `ttc.exchanges` | Per-venue API credentials (optional) |

Use **either** session (`TTC_TOKEN` + `TTC_PUBKEY`) **or** x402
(`SOLANA_SECRET_KEY` + `SOLANA_RPC`). If both are set, session auth wins.

`.env.sample` includes a `{EXCHANGE}_API_KEY` / `_API_SECRET` / `_API_PASSPHRASE`
triple for every supported venue (e.g. `BINANCE_API_KEY`, `KUCOIN_API_SECRET`),
mapping to the SDK's `credentials: { apiKey, apiSecret, passphrase }`. The full
list is the single source of truth in next-ttc's `exchangeList.ts`.

## Quick start

### Register a new account (email)

No credentials needed — `register` generates four wallets (solana, orderly, evm,
evmSigning), encrypts each private key client-side, and posts the blob to
`/api/auth/register`. It returns a session token plus the plaintext passkey and
wallet secrets for **you** to persist (the SDK never writes files).

```ts
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient();
const acct = await ttc.auth.register({ email: "me@example.com" });
// ⚠️ Save acct.passkey + acct.wallets — they cannot be recovered.
// acct.env => { TTC_EMAIL, TTC_PASSKEY, TTC_AUTH_TOKEN, TTC_PUBLIC_KEY, TTC_TOKEN_ISSUED_AT }

const authed = new TtcClient({ authToken: acct.authToken, publicKey: acct.publicKey });

// Later, log back in with email + passkey:
const { authToken } = await ttc.auth.login({ email: "me@example.com", passkey: acct.passkey });
```

> **Node only.** `register` uses `node:crypto` to build the encrypted wallet
> blob. `login` is just a POST and works anywhere. Tokens expire after 24h —
> call `auth.login` again to refresh. The crypto (PBKDF2-SHA1 apiKey, SHA-256
> passkey hash, CryptoES/OpenSSL-EVP AES-256-CBC, Ed25519 + secp256k1 wallets)
> is byte-compatible with the Tetrac web client and CLI.
>
> **Token rotation:** each `register`/`login` issues a fresh token and
> **invalidates the account's previous one** (the server stores a single
> `auth:<publicKey>`). Use the most recently returned `authToken`; don't call
> `login` and then keep using the older `register` token.

### Session auth (registered Tetracusers)

Pass your session token and the Solana public key tied to it. Sent as the
`ttc-auth-token` and `ttc-public-key` headers.

```ts
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

const news = await ttc.intelligence.news();
console.log(news.items[0]?.title);
```

### x402 micropayment auth (pay-per-call)

No account needed. Each paid endpoint costs **$0.05 USDC on Solana mainnet**.
The SDK sends the on-chain payment to the Tetractreasury and attaches the proof in
the `x-x402-payment` header automatically — you just provide a funded keypair
and an RPC endpoint.

```ts
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  x402: {
    keypair: process.env.SOLANA_SECRET_KEY!, // base58, Uint8Array, or number[]
    rpcUrl: process.env.SOLANA_RPC!,         // a mainnet RPC you trust
    onPayment: (r) => console.log("paid", r.amount, "microUSDC →", r.signature),
  },
});

// Sends one $0.05 payment, then the request.
const scan = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "4h" });
console.log(scan.data.signal.direction, scan.data.signal.confidence);
```

> ⚠️ **Every paid call is a real on-chain transaction.** Because the server
> enforces replay protection, a fresh $0.05 USDC payment is made for **each**
> request. The wallet needs USDC plus a little SOL for network fees. If both
> session and x402 are configured, session auth wins (it is free).

## API

The client groups endpoints into five resources.

### `ttc.auth` — Account

| Method | Endpoint | Description |
| --- | --- | --- |
| `register(options?)` | `POST /api/auth/register` | Create an account; generates + encrypts wallets client-side (Node only) |
| `login(params)` | `POST /api/auth/login` | Exchange email + passkey for a 24h session token |


### `ttc.markets` — Market Data

| Method | Endpoint | Description |
| --- | --- | --- |
| `hybridTickers(params?)` | `GET /api/v1/markets/hybrid-tickers` | Unified spot + perp tickers across 30+ venues |
| `fundingRates(params?)` | `GET /api/v1/markets/funding-rates` | Perpetual funding rates |
| `openInterest()` | `GET /api/v1/markets/open-interest` | Open-interest snapshot |
| `listings()` | `GET /api/v1/markets/listings` | New token listings (24h delta) |
| `submitListings(tickers)` | `POST /api/v1/markets/listings` | Diff your own ticker set |
| `volumeSnapshot(params?)` | `GET /api/v1/markets/volume-snapshot` | Cross-exchange 24h volume |
| `swapVolume()` | `GET /api/v1/markets/swap-volume` | Historical DEX swap volume |

### `ttc.scanner` — Technical Analysis

| Method | Endpoint | Description |
| --- | --- | --- |
| `run(params)` | `GET /api/v1/markets/ttc-scanner` | Multi-timeframe Gann-fan scan → trade signal |

```ts
const { data } = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "1h", bars: 1000 });
// data.signal: { direction, strength, confidence, entry, stopLoss, takeProfit1..3, riskRewardRatio }
```

### `ttc.intelligence` — Market Intelligence

| Method | Endpoint | Description |
| --- | --- | --- |
| `news()` | `GET /api/v1/markets/news` | Market-impact news feed |
| `insights(params)` | `GET /api/v1/markets/insights` | AI analysis + similar tickers |
| `calendar(params?)` | `GET /api/v1/markets/calendar` | Crypto + macro economic calendar |
| `quakes()` | `GET /api/v1/markets/quakes` | GeoJSON market-quake events |

### `ttc.exchanges` — Exchange Infrastructure

One unified interface to **34 venues**.

```ts
// Read (account-data methods need credentials)
const positions = await ttc.exchanges.read({
  method: "getPositions",
  exchange: "binance",
  apiKey: "…", apiSecret: "…",
});

// Trade — ⚠️ places a REAL order with REAL funds
const res = await ttc.exchanges.execute({
  exchangeName: "binance",
  method: "placeMarketOrder",
  params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
  credentials: { apiKey: "…", apiSecret: "…" },
});
```

## Errors

Every error extends `TtcError`. API responses map to specific subclasses:

```ts
import { TtcApiError, TtcAuthError, TtcPaymentRequiredError, TtcRateLimitError } from "@tetrac/sdk";

try {
  await ttc.markets.openInterest();
} catch (e) {
  if (e instanceof TtcPaymentRequiredError) {
    // 402 — no valid session / x402 payment was rejected
  } else if (e instanceof TtcAuthError) {
    // 401
  } else if (e instanceof TtcRateLimitError) {
    // 429
  } else if (e instanceof TtcApiError) {
    console.error(e.status, e.code, e.body);
  }
}
```

| Class | When |
| --- | --- |
| `TtcConfigError` | Bad client config (missing keypair, no `fetch`, etc.) |
| `TtcPaymentError` | The on-chain x402 payment failed to send/confirm |
| `TtcTimeoutError` | Request exceeded the configured `timeout` |
| `TtcAuthError` | HTTP 401 |
| `TtcPaymentRequiredError` | HTTP 402 |
| `TtcRateLimitError` | HTTP 429 |
| `TtcApiError` | Any other non-2xx (carries `status`, `code`, `body`) |

## Configuration

```ts
new TtcClient({
  baseUrl?: string;            // default "https://tetrac.xyz"
  authToken?: string;          // session auth (with publicKey)
  publicKey?: string;
  x402?: {                     // x402 auth
    keypair: Keypair | Uint8Array | number[] | string;
    rpcUrl?: string;           // required unless `connection` is given
    connection?: Connection;   // pre-built @solana/web3.js connection
    payTo?: string;            // defaults to the Tetractreasury
    asset?: string;            // defaults to USDC mint
    amount?: string;           // defaults to "50000" (microUSDC = $0.05)
    decimals?: number;         // defaults to 6
    commitment?: Commitment;   // defaults to "confirmed"
    onPayment?: (receipt) => void;
  };
  fetch?: typeof fetch;        // custom fetch
  timeout?: number;            // ms, default 30000
  userAgent?: string;
  defaultHeaders?: Record<string, string>;
  onReceipt?: (receipt: string | null) => void; // x-x402-receipt header
});
```

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # vitest (offline; x402 payment is stubbed)
npm run build       # tsup → dist/ (esm + cjs + d.ts)
```

## License

MIT — see [LICENSE](./LICENSE). Built against the TetracTrading API
([OpenAPI spec](https://tetrac.xyz/api), x402 details at
[`/.well-known/x402.json`](https://tetrac.xyz/.well-known/x402.json)).
