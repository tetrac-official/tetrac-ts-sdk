<div align="center">

# 📈 @tetrac/sdk

**Multi-exchange trading & market-data SDK** for Node, browsers, and edge runtimes —
**30+ CEXs and DEXs** behind one typed interface, a **multi-timeframe technical
scanner**, market intelligence, and **pluggable credential storage** so the same
trading code runs in a browser and in a local agent.

[![npm version](https://img.shields.io/npm/v/@tetrac/sdk?logo=npm&color=cb3837)](https://www.npmjs.com/package/@tetrac/sdk)
[![types](https://img.shields.io/npm/types/@tetrac/sdk?logo=typescript&logoColor=white)](https://www.npmjs.com/package/@tetrac/sdk)
[![license](https://img.shields.io/npm/l/@tetrac/sdk?color=3da638)](#-license)
[![node](https://img.shields.io/node/v/@tetrac/sdk?logo=node.js&logoColor=white)](https://nodejs.org)
[![CI](https://github.com/tetrac-official/tetrac-ts-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/tetrac-official/tetrac-ts-sdk/actions/workflows/ci.yml)

[**npm**](https://www.npmjs.com/package/@tetrac/sdk) ·
[Documentation](./docs/README.md) ·
[API reference](./docs/api-reference.md) ·
[Examples](./examples/) ·
[Changelog](./CHANGELOG.md)

</div>

---

| | |
| --- | --- |
| 🌐 **Isomorphic core** | No Node built-ins, no Solana, no runtime globals. Bundles for a browser, edge runtime, Node, Deno, or Bun with **zero bundler configuration** — enforced by a test, not by discipline. |
| 🪶 **5 KB gzipped** | Core entry. **5 packages** installed, **0 audit findings**; everything runtime-specific is an opt-in subpath. |
| 🔑 **Pluggable credentials** | `.env` on a server, AES-GCM encrypted-on-device in a browser, or memory-only. Same trading code, one line different. |
| 🧮 **Typed end to end** | Tree-shakeable, with correct ESM + CommonJS types in all four resolution modes — verified against the published tarball in CI. |
| 🪙 **Optional x402 payments** | Pay-per-call auth over Solana, behind a subpath, so you only carry the bundle cost if you use it. |

## 📦 Install

```bash
npm install @tetrac/sdk
```

Requires **Node ≥ 20.19**, or any browser / edge runtime with Web Crypto.

Nothing else is pulled in. For x402 micropayment auth, add its optional peers:

```bash
npm install @solana/web3.js @solana/spl-token
```

## 🚀 Quick start

### 1. Authenticate

**With a Tetracsession** — free, and the right choice if your users have accounts.
Registration and login live in
[`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk); this SDK
consumes the session it mints.

```ts
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});
```

**Or pay per call** — no account, **$0.05 USDC on Solana mainnet** per paid
request, from a wallet you fund.

```ts
import { X402Signer } from "@tetrac/sdk/x402";

const ttc = new TtcClient({
  x402: new X402Signer({ keypair: process.env.SOLANA_SECRET_KEY!, rpcUrl: process.env.SOLANA_RPC! }),
});
```

> ⚠️ **Every paid call is a real on-chain transaction.** The server enforces
> replay protection, so each request pays again. If both modes are configured,
> session auth wins.

Details, including how to pay through something other than a Solana keypair:
[docs/authentication.md](./docs/authentication.md).

### 2. Call something

```ts
const news = await ttc.intelligence.news();
const funding = await ttc.markets.fundingRates({ symbol: "BTCUSDT" });
const { data } = await ttc.scanner.run({ symbol: "BTCUSDT", timeframe: "1h" });

console.log(data.signal.direction, data.signal.confidence); // "LONG" "HIGH"
```

| Resource | What's there |
| --- | --- |
| `ttc.markets` | Tickers, funding rates, open interest, new listings, cross-exchange and DEX volume |
| `ttc.scanner` | Multi-timeframe Quadrant scan → a trade signal with entry, stop, and targets |
| `ttc.intelligence` | News, AI insights, economic calendar, market-quake events |
| `ttc.exchanges` | One interface to 34 venues — normalized reads and order execution |

Full method list: [docs/api-reference.md](./docs/api-reference.md).

### 3. Trade (needs exchange API keys)

Keys are passed inline or resolved from a **credential provider** — the one line
that differs between a server agent and a browser app:

```ts
import { EnvCredentials } from "@tetrac/sdk/node";     // keys from .env
import { EncryptedVault } from "@tetrac/sdk/browser";  // AES-GCM, on the user's device
import { MemoryCredentials } from "@tetrac/sdk";       // session-only

const ttc = new TtcClient({ authToken, publicKey, credentials: new EnvCredentials() });

// …identical from here, whichever provider you chose
const balances = await ttc.exchanges.getBalance("binance");
const positions = await ttc.exchanges.getPositions("hyperliquid");

// ⚠️ places a REAL order with REAL funds
await ttc.exchanges.execute({
  exchangeName: "binance",
  method: "placeMarketOrder",
  params: { symbol: "BTCUSDT", side: "buy", quantity: 0.01 },
});
```

> 🔐 **Browser storage has limits.** If you are putting `EncryptedVault` in
> front of end users, read
> [what it does and does not protect against](./docs/credentials.md#browser-key-storage--read-this-before-shipping)
> before you ship. It defends against storage theft, not against XSS.

### 4. Handle failures

Every error extends `TtcError`; API responses map to subclasses you can branch
on. For anything shown to a user, prefer `detail` — it carries the venue's own
complaint ("API-key format invalid") rather than the generic outer message.

```ts
import { TtcApiError, TtcAuthError } from "@tetrac/sdk";

try {
  await ttc.markets.openInterest();
} catch (e) {
  if (e instanceof TtcAuthError) refreshSession();          // 401
  else if (e instanceof TtcApiError) setError(e.detail ?? e.message);
}
```

The full hierarchy is in [docs/errors.md](./docs/errors.md).

## 🧪 Examples

Runnable, and typechecked in CI against `src/`, so a breaking change fails in the
commit that introduces it rather than after publish.

| File | Shows |
| --- | --- |
| [`local-agent.ts`](./examples/local-agent.ts) | A trading agent on your own machine — `EnvCredentials`, typed reads |
| [`browser-vault.ts`](./examples/browser-vault.ts) | The same code in a browser — `EncryptedVault`, keys never leave the device |
| [`session-auth.ts`](./examples/session-auth.ts) | Market data with a session token |
| [`volume-snapshot.ts`](./examples/volume-snapshot.ts) | Cross-exchange 24h volume league table, plus OI per venue |
| [`swap-volume.ts`](./examples/swap-volume.ts) | 30-day DEX swap-volume trend, charted in the terminal |
| [`scanner-signal.ts`](./examples/scanner-signal.ts) | Scan → size against real balances → place an order |
| [`x402-payment.ts`](./examples/x402-payment.ts) | Pay-per-call auth, no account |
| [`account-crypto.ts`](./examples/account-crypto.ts) | Recover a wallet secret from a stored blob |

`local-agent.ts` and `browser-vault.ts` are deliberately the same program with
one line different. That is the whole thesis of 0.2.

```bash
npx tsx examples/local-agent.ts
```

## 📚 Documentation

| Page | Covers |
| --- | --- |
| [authentication.md](./docs/authentication.md) | Session tokens, x402 micropayments, where accounts come from |
| [credentials.md](./docs/credentials.md) | Exchange API keys — providers, browser storage, writing your own |
| [api-reference.md](./docs/api-reference.md) | Every resource and method, typed reads, raw dispatch |
| [configuration.md](./docs/configuration.md) | Client and signer options, environment variables |
| [errors.md](./docs/errors.md) | The error hierarchy, and which message to show a user |
| [architecture.md](./docs/architecture.md) | Subpaths, bundle budget, the import boundaries that keep it isomorphic |
| [crypto.md](./docs/crypto.md) | `@tetrac/sdk/crypto` — key derivation and wallet-blob decryption |
| [migration-0.1-to-0.2.md](./docs/migration-0.1-to-0.2.md) | Upgrading from 0.1.x |
| [development.md](./docs/development.md) | Building, testing, and publishing this package |

## 🔄 Upgrading from 0.1.x

`X402Signer` moved to `@tetrac/sdk/x402` and is now constructed by you, `ttc.auth`
was removed in favour of [`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk),
and the browser workarounds for `fetch` and `crypto` can be deleted. Everything
else is source-compatible — full table in
[docs/migration-0.1-to-0.2.md](./docs/migration-0.1-to-0.2.md).

## 📄 License

MIT — see [LICENSE](./LICENSE). Built against the TetracTrading API
([OpenAPI spec](https://tetrac.xyz/api), x402 details at
[`/.well-known/x402.json`](https://tetrac.xyz/.well-known/x402.json)).

<div align="center">
<sub>Built by <a href="https://tetrac.xyz">Tetrac</a> · <a href="https://www.npmjs.com/package/@tetrac/sdk">npm</a> · <a href="https://github.com/tetrac-official/tetrac-ts-sdk/issues">Report an issue</a></sub>
</div>
