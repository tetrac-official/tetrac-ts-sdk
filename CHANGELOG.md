# Changelog

## 0.2.0 — released

Isomorphic rewrite. The main entry now bundles for a browser with no aliases and
no polyfills.

### Breaking

- `X402Signer` moved to `@tetrac/sdk/x402`; `TtcClient` takes a pre-built signer
  (`x402: new X402Signer({…})`) instead of options.
- `@solana/web3.js` and `@solana/spl-token` are optional peer dependencies —
  install them only for x402.
- Account crypto moved to `@tetrac/sdk/crypto`.
- `ttc.auth` removed. Use [`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk).
- Node ≥ 20.19 required.
- Default `baseUrl` is now `https://www.tetrac.xyz` (the apex breaks CORS preflight).

### Added

- `CredentialProvider`: `EnvCredentials` (`/node`), `EncryptedVault` (`/browser`),
  `MemoryCredentials`, `staticCredentials`. Credentials resolve per call; inline
  still overrides.
- `TtcApiError.detail` — the venue's own error message.
- Subpaths: `/credentials`, `/node`, `/browser`, `/crypto`, `/x402`.
- Typed exchange reads: `getPositions`, `getBalance`, `getOrders`,
  `getBestBidAsk` — normalized across venues, each record keeps `raw`.

### Fixed

- `fetch` was invoked as a method, so browsers threw `Illegal invocation`.
- `ExchangeName` is now open (`KnownExchangeName | (string & {})`); added
  `edgex`, `doji`, `xbtfx`, `evedex`.
- `@noble/hashes` v2 subpath imports; declarations emitted by `tsc` (TypeScript 7
  ships no JS compiler API); correct CJS types.
- `SDK_VERSION` is generated from `package.json`.

### Internal

- Core: 5 KB gzip, 5 install-time packages, 0 audit findings (was ~65 and 9).
- Account crypto on `@noble/*` + Web Crypto — no `node:crypto`, no Solana.
  Byte-compatibility pinned by RFC 8032 / FIPS 180-4 / OpenSSL vectors.
- `test/import-boundary.test.ts` enforces the entry boundaries.

## 0.1.1

Hotfix: `POST` only on `/api/v1/exchanges`; removed `GET`.

## 0.1.0

Initial release.
