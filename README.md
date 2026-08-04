# @tetrac/sdk

TypeScript SDK for the **TetracTrading API** (`https://tetrac.xyz`) — multi-exchange
market data, the Tetractechnical scanner, market intelligence, and trade
execution across 30+ CEXs and DEXs.

Built to run the same way in a **browser** and in a **local trading agent**.

- ✅ **Isomorphic core** — no Node built-ins, no Solana, no globals. Bundles for a
  browser, edge runtime, Node, Deno, or Bun with **zero bundler configuration**.
- ✅ **5 KB gzipped** core; **5 packages** installed; **0 audit findings**.
- ✅ **Pluggable credentials** — `.env` on a server, encrypted-on-device in a
  browser, or memory-only. Same trading code, one line different.
- ✅ Fully typed, tree-shakeable, correct ESM + CommonJS types in all four
  resolution modes.
- ✅ Optional pay-per-call **Solana x402** micropayments, behind a subpath so you
  only pay the bundle cost if you use it.

## Install

```bash
npm install @tetrac/sdk
```

Requires **Node ≥ 20.19**, or any browser / edge runtime with Web Crypto.

Nothing else is pulled in. If you want x402 micropayment auth, install its
optional peers as well:

```bash
npm install @solana/web3.js @solana/spl-token
```

## Architecture

The package is one isomorphic core plus opt-in subpaths. Nothing runtime-specific
is reachable from the main entry, which is what removes the bundler config.

| Import | Runtime | Contents | gzip |
| --- | --- | --- | --- |
| `@tetrac/sdk` | anywhere | `TtcClient`, resources, errors, types | 5.0 KB |
| `@tetrac/sdk/credentials` | anywhere | `CredentialProvider`, `MemoryCredentials`, `staticCredentials` | 0.1 KB |
| `@tetrac/sdk/browser` | browser | `EncryptedVault` — AES-GCM at rest, non-extractable key | 2.1 KB |
| `@tetrac/sdk/node` | Node | `EnvCredentials`, `resolveBaseUrlFromEnv` | 0.6 KB |
| `@tetrac/sdk/crypto` | anywhere | account key derivation + CryptoES decryption | 1.5 KB |
| `@tetrac/sdk/x402` | anywhere | `X402Signer` — needs the Solana optional peers | 1.3 KB |

Two rules hold this together, and both are asserted by
`test/import-boundary.test.ts` rather than left to discipline:

1. **The core reaches no Node built-in and no `@solana/*`.** A single re-added
   import would put the bundler workaround back on every integrator.
2. **Runtime globals stay in their own subpath** — `process`/`Buffer` only under
   `/node`, `localStorage`/`indexedDB` only under `/browser`. These leave no
   import to grep for and fail only at runtime, which is exactly how ≤ 0.1.1
   broke in browsers.

## Credentials

Exchange API keys can be passed inline per call, or resolved from a
**`CredentialProvider`**. The provider is the one line that differs between a
server agent and a browser app:

```ts
import { TtcClient } from "@tetrac/sdk";

// Local agent — keys from the environment
import { EnvCredentials } from "@tetrac/sdk/node";
const ttc = new TtcClient({ authToken, publicKey, credentials: new EnvCredentials() });

// Browser — keys encrypted at rest on the user's own device
import { EncryptedVault } from "@tetrac/sdk/browser";
const ttc = new TtcClient({ authToken, publicKey, credentials: new EncryptedVault() });

// Either — session-only, nothing persisted
import { MemoryCredentials } from "@tetrac/sdk";
const ttc = new TtcClient({ authToken, publicKey, credentials: new MemoryCredentials() });

// …everything from here is identical
const positions = await ttc.exchanges.read({ method: "getPositions", exchange: "hyperliquid" });
```

| Provider | Import | Storage |
| --- | --- | --- |
| `EnvCredentials` | `@tetrac/sdk/node` | `{VENUE}_API_KEY` / `_API_SECRET` / `_API_PASSPHRASE`, re-read per call so a rotated key needs no restart |
| `EncryptedVault` | `@tetrac/sdk/browser` | AES-GCM ciphertext in `localStorage`, key non-extractable in IndexedDB |
| `MemoryCredentials` | `@tetrac/sdk` | In-process `Map`, gone on reload |
| `staticCredentials({…})` | `@tetrac/sdk` | A frozen literal — tests and scripts |

Inline credentials still work and still win when both are present, so you can
override the provider for a single call — which is what
`testConnection`-style probes want, since the user has not saved those keys yet.

### Browser key storage — read this before shipping

`EncryptedVault` protects against anything that can **read storage but not run
script** on your origin: a stolen profile directory, a filesystem backup, an
extension reading `localStorage`, a pasted devtools dump. Those get ciphertext
and a key handle that `exportKey` refuses to unwrap.

It does **not** protect against script execution on your origin. XSS can call
`vault.get()` exactly as your app does. No browser primitive fixes this. The real
mitigations are venue-side, and belong in your UI at the point of key entry:

- create **trade-only** API keys with withdrawals disabled;
- add an IP allowlist where the venue supports one;
- prefer `MemoryCredentials` for high-value accounts.

Tell your users this. Do not describe it as "secure storage".

## Environment (Node)

`.env` is a server-side concept and lives behind `@tetrac/sdk/node`. In a browser
there is no `.env`, and `NEXT_PUBLIC_*` would publish your users' keys to every
visitor — use a provider instead.

```bash
cp .env.sample .env   # gitignored; never commit real keys
```

| Variable | Used by | Description |
| --- | --- | --- |
| `TTC_BASE_URL` | `resolveBaseUrlFromEnv()` | Override the API origin (e.g. a local dev server) |
| `TTC_TOKEN` | session auth | Tetracsession token (`ttc-auth-token`, 24h expiry) |
| `TTC_PUBKEY` | session auth | Solana public key tied to the session |
| `SOLANA_SECRET_KEY` | x402 auth | Funding wallet secret key (base58 or `number[]`) — **keep secret** |
| `SOLANA_RPC` | x402 auth | Solana mainnet RPC endpoint |
| `{EXCHANGE}_API_KEY` / `_API_SECRET` / `_API_PASSPHRASE` | `EnvCredentials` | Per-venue API credentials |

The core never reads `process.env` itself — under a bundler `process.env.FOO` is
statically replaced at build time, so an ambient read from shared code is either
undefined or silently frozen to whatever the build saw. Be explicit:

```ts
import { resolveBaseUrlFromEnv } from "@tetrac/sdk/node";
new TtcClient({ baseUrl: resolveBaseUrlFromEnv(), /* … */ });
```

## Quick start

### Getting an account

**Account registration and login live in [`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk), not here.** This SDK
consumes the session it mints:

```ts
import { createAuthClient } from "@tetrac/login-sdk/client";
import { TtcClient } from "@tetrac/sdk";

const auth = createAuthClient({
  apiBaseUrl: "https://www.tetrac.xyz/api/auth",
  config: { appId: "tetrac", securityLevel: 2 },
});
const session = await auth.register({ email: "me@example.com", passkey });

const ttc = new TtcClient({ authToken: session.authToken, publicKey: session.publicKey });
```

Note the `www.` — the apex `tetrac.xyz` answers with a 308 to the www host, and
browsers do not follow redirects on a CORS preflight.

> **Why not here?** Versions ≤ 0.1.1 shipped a `ttc.auth` resource that posted
> the pre-`login-sdk` payload shape (`pubKey` + `hashedPasskey`) and got
> `400 publicKey required` from production — it could not succeed. It was also
> the only thing in the package that needed `node:crypto`, which forced every
> browser integrator to alias `crypto` in their bundler for a code path they
> could never call. It was removed rather than repaired; `@tetrac/login-sdk` is
> the one implementation of the wire contract.

### Account crypto — `@tetrac/sdk/crypto`

The derivation and encryption primitives survive the removal, behind an explicit
subpath. They are byte-compatible with the Tetrac web client and Rust CLI
(PBKDF2-SHA1 apiKey, SHA-256 passkey hash, CryptoES/OpenSSL-EVP AES-256-CBC,
Ed25519 + secp256k1 wallets), so a CLI, a server, or a browser can recover a
wallet secret from a blob it already holds:

```ts
import { cryptoEsDecrypt, deriveApiKey } from "@tetrac/sdk/crypto";

const apiKey = deriveApiKey(passkey, email);
const solanaSecretHex = cryptoEsDecrypt(storedEncryptedPrivateKey, apiKey);
```

> **Isomorphic**, on audited `@noble/*` primitives plus `crypto.getRandomValues`
> — it runs in a browser, Node, Deno, Bun, or an edge runtime unmodified. It is
> a separate subpath because most consumers never need it, not because it needs
> Node: `deriveApiKey` is a deliberate ~100k-iteration PBKDF2 and does not
> belong in a bundle that only reads tickers. It is also synchronous and takes a
> few hundred milliseconds — in a UI, run it in a worker or off the interaction
> path. `test/import-boundary.test.ts` asserts that neither entry can reach a
> Node built-in.
>
> Note that `@tetrac/login-sdk` derives at `securityLevel: 2` (600k PBKDF2
> iterations) while these primitives use 100k — they describe the older wire
> format. Derivation parameters are a wire contract: do not change them here
> without a coordinated migration across the web client and CLI.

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

### x402 micropayment auth (pay-per-call) — `@tetrac/sdk/x402`

No account needed. Each paid endpoint costs **$0.05 USDC on Solana mainnet**.
The signer sends the on-chain payment to the Tetractreasury and attaches the proof
in the `x-x402-payment` header — you provide a funded keypair and an RPC.

```bash
npm install @solana/web3.js @solana/spl-token   # optional peers
```

```ts
import { TtcClient } from "@tetrac/sdk";
import { X402Signer } from "@tetrac/sdk/x402";

const ttc = new TtcClient({
  x402: new X402Signer({
    keypair: process.env.SOLANA_SECRET_KEY!, // base58, Uint8Array, or number[]
    rpcUrl: process.env.SOLANA_RPC!,         // a mainnet RPC you trust
    onPayment: (r) => console.log("paid", r.amount, "microUSDC →", r.signature),
  }),
});

// Sends one $0.05 payment, then the request.
const scan = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "4h" });
console.log(scan.data.signal.direction, scan.data.signal.confidence);
```

> ⚠️ **Every paid call is a real on-chain transaction.** Because the server
> enforces replay protection, a fresh $0.05 USDC payment is made for **each**
> request. The wallet needs USDC plus a little SOL for network fees. If both
> session and x402 are configured, session auth wins (it is free).

> **Why an instance, not options?** `TtcClient` takes a pre-built signer because
> constructing one requires `@solana/web3.js` — 58 KB gzipped across 60
> transitive packages, and every open advisory in this project's tree. Naming the
> concrete class in the core would make all of that mandatory for the majority of
> users, who authenticate with a session and never make a payment. The core only
> knows the structural `PaymentSigner` interface:
>
> ```ts
> interface PaymentSigner { createHeader(): Promise<string> }
> ```
>
> Implement it yourself to pay through a different rail, a custodial service, or
> a stub in tests.

## API

The client groups endpoints into four resources. (Account auth is not one of
them — see [Getting an account](#getting-an-account).)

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

#### Typed reads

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

#### Raw dispatch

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

`ExchangeName` is **open** — `KnownExchangeName | (string & {})`. You get
autocomplete for the venues this release knows about, and any newer venue the
live API dispatches still typechecks, so a venue does not have to wait for an SDK
release to be usable.

When neither inline credentials nor a provider can supply keys for a venue, the
call fails with a `TtcConfigError` naming that venue — rather than sending an
empty key and getting an opaque signature error back from the exchange.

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
| `TtcApiError` | Any other non-2xx (carries `status`, `code`, `body`, `detail`) |

### `TtcApiError.detail` — the message worth showing a user

The exchange dispatcher nests a venue's own complaint under `error.error`, while
the outer message stays generic. The inner string is the actionable one:

```ts
catch (e) {
  if (e instanceof TtcApiError) {
    // "API-key format invalid" rather than "Exchange request failed"
    setError(e.detail ?? e.message);
  }
}
```

`detail` walks `error → message → msg → detail` to a bounded depth and returns
`undefined` when the API explained nothing — so `detail ?? message` lets you tell
the two cases apart.

## Configuration

```ts
new TtcClient({
  baseUrl?: string;              // default "https://www.tetrac.xyz" — see below
  authToken?: string;            // session auth (with publicKey)
  publicKey?: string;
  x402?: PaymentSigner;          // pre-built, e.g. new X402Signer({…}) from /x402
  credentials?: CredentialProvider; // EnvCredentials | EncryptedVault | MemoryCredentials
  fetch?: typeof fetch;          // custom fetch
  timeout?: number;              // ms, default 30000
  userAgent?: string;
  defaultHeaders?: Record<string, string>;
  onReceipt?: (receipt: string | null) => void; // x-x402-receipt header
});
```

`X402Signer` options (from `@tetrac/sdk/x402`):

```ts
new X402Signer({
  keypair: Keypair | Uint8Array | number[] | string;
  rpcUrl?: string;           // required unless `connection` is given
  connection?: Connection;   // pre-built @solana/web3.js connection
  payTo?: string;            // defaults to the Tetractreasury
  asset?: string;            // defaults to USDC mint
  amount?: string;           // defaults to "50000" (microUSDC = $0.05)
  decimals?: number;         // defaults to 6
  commitment?: Commitment;   // defaults to "confirmed"
  onPayment?: (receipt) => void;
});
```

> **Note the `www.` in the default origin.** The apex `tetrac.xyz` answers with a
> 308 to the www host, and browsers do not follow redirects on a CORS preflight —
> so an apex default fails every cross-origin request before it is sent. Harmless
> on a server, fatal in a browser. Do not "tidy" it away.

You do **not** need to pass `fetch` in a browser. Versions ≤ 0.1.1 invoked it as
`this.options.fetch(…)`, which rebinds `this` and makes the browser's
brand-checked native `fetch` throw `Illegal invocation`; integrators worked around
it with `fetch: (i, n) => globalThis.fetch(i, n)`. Fixed, and covered by a
regression test.

## Examples

Runnable, and typechecked in CI — [`examples/tsconfig.json`](./examples/tsconfig.json)
points the package specifiers at source, so a breaking change fails in the commit
that introduces it rather than after publish.

| File | Shows |
| --- | --- |
| [`local-agent.ts`](./examples/local-agent.ts) | A trading agent on your own machine — `EnvCredentials`, typed reads |
| [`browser-vault.ts`](./examples/browser-vault.ts) | The same code in a browser — `EncryptedVault`, keys never leave the device |
| [`session-auth.ts`](./examples/session-auth.ts) | Market data with a session token |
| [`scanner-signal.ts`](./examples/scanner-signal.ts) | Scan → size against real balances → place an order |
| [`x402-payment.ts`](./examples/x402-payment.ts) | Pay-per-call auth, no account |
| [`account-crypto.ts`](./examples/account-crypto.ts) | Recover a wallet secret from a stored blob |

`local-agent.ts` and `browser-vault.ts` are deliberately the same program with
one line different. That is the whole thesis of 0.2.

```bash
npx tsx examples/local-agent.ts
```

## Migrating from 0.1.x

| Was | Now |
| --- | --- |
| `import { X402Signer } from "@tetrac/sdk"` | `import { X402Signer } from "@tetrac/sdk/x402"` |
| `new TtcClient({ x402: { keypair, rpcUrl } })` | `new TtcClient({ x402: new X402Signer({ keypair, rpcUrl }) })` |
| `@solana/*` installed automatically | optional peers — install them only for x402 |
| `import { deriveApiKey } from "@tetrac/sdk"` | `from "@tetrac/sdk/crypto"` |
| `ttc.auth.register()` / `ttc.auth.login()` | [`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk) — see above |
| `fetch: (i, n) => globalThis.fetch(i, n)` workaround | delete it |
| bundler alias for `crypto` + a fake module | delete it |
| `id as ExchangeName` casts | delete them — the union is open now |
| Node ≥ 18 | Node ≥ 20.19 |

Everything else is source-compatible. Credentials passed inline to
`ttc.exchanges.*` still work exactly as before.

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # vitest — node + jsdom projects, offline (x402 is stubbed)
npm run build       # tsup (js) + tsc (types) → dist/
```

Before publishing, these should all be clean:

```bash
npx @arethetypeswrong/cli --pack .   # ESM/CJS type resolution, all subpaths
npx publint                          # packaging correctness
npm audit --omit=dev                 # what consumers actually install
```

Two notes for anyone touching the build:

- **Declarations come from `tsc`, not tsup.** TypeScript 7 is the native Go port
  and ships no JS compiler API, so tsup's `dts` step (`rollup-plugin-dts`)
  crashes on load. `scripts/build-types.mjs` emits two trees — `dist/` for ESM and
  `dist/cjs/` with its own `{"type":"commonjs"}` marker — which is what keeps
  `require()` from resolving ESM-flavoured types.
- **`test/import-boundary.test.ts` is a guardrail, not a unit test.** It walks the
  static import graph per entry and fails if the core gains a Node built-in, a
  `@solana/*` import, or a runtime-specific global. If it fails, the fix is
  almost never to change the test.

## License

MIT — see [LICENSE](./LICENSE). Built against the TetracTrading API
([OpenAPI spec](https://tetrac.xyz/api), x402 details at
[`/.well-known/x402.json`](https://tetrac.xyz/.well-known/x402.json)).
