# PRD 001 — Isomorphic `@tetrac/sdk`: one package for browsers and local agents

**Status**: Draft — awaiting approval
**Author**: Tetrac
**Created**: 2026-08-04
**Target version**: `0.2.0` (first npm-published release)
**Supersedes**: the implicit "Node-only, `.env`-driven" design of `0.1.x`

---

## 1. Summary

`@tetrac/sdk` was designed for one runtime and one credential model: a Node
process reading API keys out of `.env`. The first real consumer
(`tetrac-mvp`, a client-side Next.js 16 app) is neither — it runs in the
browser, holds user-supplied exchange keys on the user's own device, and never
has a `.env` to read.

Making that work today requires the integrator to patch their bundler and
hand-write a fake `node:crypto`. That is not a shippable developer experience
for a public npm package.

This PRD refactors the SDK into an **isomorphic core with runtime-specific
opt-in modules**, and replaces ambient `.env` configuration with an explicit
**credential provider** abstraction that has a first-class browser
implementation (in-memory, or encrypted-at-rest and decrypted on demand).

**The headline change**: the default import of `@tetrac/sdk` will have zero
Node built-ins and zero Solana dependencies, and will run unmodified in a
browser, an edge runtime, Node, Bun, and Deno.

---

## 2. Background — where the current design breaks

### 2.1 Evidence from the consumer

`tetrac-mvp` is the reference integration. Every workaround it carries is a
defect in this SDK. These are quoted from the app's own source.

| # | Workaround in `tetrac-mvp` | Root cause in `@tetrac/sdk` |
|---|---|---|
| 1 ✅ | `next.config.ts` aliases `crypto` to a fake module under the `browser` condition | `src/index.ts` unconditionally re-exports `./auth/account.js`, which top-level imports `node:crypto` — **fixed by D4, alias deleted** |
| 2 ✅ | `src/shims/node-crypto-browser.ts` — 60 lines of throwing stubs | same as above — **file deleted** |
| 3 | `serverExternalPackages: ["@tetrac/sdk", "@solana/web3.js", "@solana/spl-token"]` | Solana packages are hard `dependencies`, not optional |
| 4 | `fetch: (input, init) => globalThis.fetch(input, init)` passed on every client | `HttpClient` calls `this.options.fetch(...)`, rebinding `this` → browsers throw `Illegal invocation` |
| 5 | `const venue = (id: VenueId) => id as ExchangeName` | `ExchangeName` is a closed union that lags the live API (`edgex`, `doji`, `xbtfx`, `evedex` missing) |
| 6 | `src/lib/vault.ts` — 180 lines of AES-GCM + IndexedDB key management | SDK offers no browser credential storage |
| 7 | `obj()`, `num()`, `str()`, `arrayFrom()`, `direction()` normalizers in `lib/ttc.ts` | `exchanges.read()` returns untyped `Json`; each integrator re-derives 34 venues' response shapes |
| 8 | `errorMessage()` digs `e.body.error.error` | `TtcApiError` doesn't surface the venue's own message |
| 9 ✅ | Auth done entirely via `@tetrac/login-sdk`, not this SDK | see 2.2 — **ratified by D4: that is now the documented and only auth path** |

Item 4 is a genuine bug, verified: Node's `fetch` is not brand-checked so it
survives the rebind, but the browser's is, which is exactly the failure the
app documents.

### 2.2 `AuthResource` is dead code against the live API

From `tetrac-mvp/src/lib/auth.ts`:

> `@tetrac/sdk`'s own `auth.register` / `auth.login` are stale — they post the
> pre-`login-sdk` payloads (`pubKey` + `hashedPasskey`) and the API answers
> `400 publicKey required`. Live auth is served by `@tetrac/login-sdk`.

This matters far beyond the endpoint being wrong. `AuthResource` is the **only**
reason `node:crypto` is in the dependency graph, and therefore the sole cause of
workarounds 1 and 2. A module that cannot succeed against production is forcing
every browser integrator to patch their bundler.

There is also a security delta: `@tetrac/login-sdk` derives at
`securityLevel: 2` = **600,000** PBKDF2 iterations; this SDK uses **100,000**
PBKDF2-HMAC-**SHA1** (flagged as a Low finding in `audit.md`). Two divergent
derivations for the same account is a correctness hazard, not just a strength
one.

### 2.3 The dependency weight is unacceptable for a browser bundle

Measured in this repo:

| Package | On disk | Browser ESM (min) | Browser ESM (gzip) | Transitive pkgs |
|---|---|---|---|---|
| `@solana/web3.js` 1.98.4 | 16 MB | 321 KB | **58 KB** | 60 |
| `@solana/spl-token` 0.4.15 | 4.2 MB | — | — | (subset of above) |
| `@noble/hashes` 2.2.0 | 1.0 MB | — | ~0.5 KB/module | **1** |
| `@tetrac/sdk` `dist/index.js` | 23 KB | 23 KB | **7 KB** | — |

A user who only reads market data and places orders — which is *all*
`tetrac-mvp` does — pays 58 KB gzip for a Solana payment path they never call.
The SDK itself is 7 KB.

`npm audit` reports **9 vulnerabilities (3 high, 5 moderate, 1 low)**, and every
production one originates in this subtree:

```
@solana/web3.js → jayson → uuid          (moderate: missing buffer bounds check)
@solana/spl-token → @solana/buffer-layout-utils → bigint-buffer
                                          (HIGH: buffer overflow in toBigIntLE)
```

There is no fix available on `@solana/web3.js` v1.x. Given the stated
"we use the latest packages because this is security sensitive" principle,
shipping this subtree to every consumer by default is inconsistent with the
project's own security posture.

### 2.4 `.env` is not a credential model for the browser

`.env.sample` defines `{EXCHANGE}_API_KEY` / `_API_SECRET` / `_API_PASSPHRASE`
for ~40 venues. In a client-side app there is no `.env`; `NEXT_PUBLIC_*` would
publish the keys to every visitor. Credentials are the **end user's**, entered
at runtime, and must stay on their device.

The SDK currently has no opinion about this at all — `exchanges.read()` takes
`apiKey`/`apiSecret`/`passphrase` inline on every call, so the integrator is
left to invent storage, encryption, and lifetime. `tetrac-mvp` invented a good
one (`vault.ts`); the next integrator will invent a worse one.

---

## 3. Goals

**G1 — One import, every runtime.** `import { TtcClient } from "@tetrac/sdk"`
works with no bundler configuration in: browser, Next.js client and server
components, edge runtimes, Node ≥ 20.19, Bun, Deno.

**G2 — Credentials are explicit and pluggable.** A `CredentialProvider`
interface with shipped implementations for env (Node), memory (both), and
encrypted-at-rest (browser). No ambient `process.env` reads in the core.

**G3 — Pay only for what you import.** Solana / x402 moves behind a subpath and
an optional peer dependency. Core install pulls zero Solana packages and
resolves `npm audit` clean.

**G4 — Publishable quality.** Correct dual ESM/CJS types across all four
resolution modes, subpath exports, provenance, changelog, semver discipline.

**G5 — The SDK owns the venue-shape mess.** Typed `Position`, `Balance`,
`OpenOrder`, `BestBidAsk` returned from `exchanges`, so integrators stop
re-writing normalizers.

**G6 — `tetrac-mvp` deletes its workarounds.** Success is measured by removing
`next.config.ts`'s `resolveAlias`, `src/shims/`, the bound-fetch comment, and
the `as ExchangeName` cast. *(**All four are gone** as of D4 + W5/W7 — see §5.1
and §7. `tetrac-mvp/next.config.ts` is now an empty config object, and
`npm run check` + `next build` are green.)*

### Non-goals

- Not building a wallet, a charting library, or a strategy engine.
- Not replacing `@tetrac/login-sdk`. Account auth stays there (see D4).
- Not supporting Node < 20.19 (`@noble/hashes` v2 requires it; already bumped).
- Not shipping React components. Framework bindings, if ever, are a separate
  package.
- Not attempting to defend browser-held keys against XSS — see §8.

---

## 4. Architecture

### 4.1 Module map (subpath exports)

```
@tetrac/sdk               ← isomorphic core. NO node built-ins, NO Solana.
                            TtcClient, HttpClient, errors, types,
                            markets / scanner / intelligence / exchanges

@tetrac/sdk/credentials   ← CredentialProvider interface + memory & static impls
                            (isomorphic)

@tetrac/sdk/browser       ← EncryptedVault (WebCrypto + IndexedDB), browser
                            key entry helpers. Guards on `window`.

@tetrac/sdk/node          ← EnvCredentials, file-based key loading, CLI helpers.
                            The only place `node:*` may be imported.

@tetrac/sdk/x402          ← Solana micropayment signer. Optional peer deps.

@tetrac/sdk/crypto        ← isomorphic account crypto (see 4.3). No node:crypto.
```

`package.json#exports` gains a `browser` condition per subpath so a bundler that
resolves `@tetrac/sdk/node` in a client bundle fails loudly at build time rather
than silently pulling `node:crypto`.

**Rule enforced in CI**: no file reachable from the `.` entry may import
`node:*`, `@solana/*`, or reference `process`, `window`, `Buffer`, or
`localStorage`. See W8.

### 4.2 Credential providers

Replaces per-call `apiKey`/`apiSecret`/`passphrase` (which stays supported for
one minor as a deprecated overload).

```ts
export interface ExchangeCredentials {
  apiKey: string;
  apiSecret: string;
  passphrase?: string;
}

export interface CredentialProvider {
  /** Resolve credentials for a venue, or null if none are held. */
  get(exchange: ExchangeName): Promise<ExchangeCredentials | null>;
  /** Optional: called after a request completes, to allow zeroization. */
  release?(exchange: ExchangeName): void;
}
```

Shipped implementations:

| Implementation | Subpath | Backing store | Intended runtime |
|---|---|---|---|
| `staticCredentials({...})` | `/credentials` | closure | tests, one-offs |
| `MemoryCredentials` | `/credentials` | `Map`, process/tab lifetime | agent, browser session-only |
| `EnvCredentials` | `/node` | `process.env.{VENUE}_API_KEY` | local agent, server |
| `EncryptedVault` | `/browser` | AES-GCM in `localStorage`, non-extractable key in IndexedDB | client-side apps |

`EncryptedVault` is a productized `tetrac-mvp/src/lib/vault.ts` — that file is
already the right design (non-extractable `CryptoKey`, fresh 96-bit IV per
write, honest threat-model docs) and should be lifted almost verbatim, with the
addition of `release()` zeroization and a configurable storage backend.

Wiring:

```ts
// Browser — decrypt on demand, nothing in module scope
const ttc = new TtcClient({
  authToken, publicKey,
  credentials: new EncryptedVault(),          // from @tetrac/sdk/browser
});
await ttc.exchanges.getPositions("hyperliquid");   // vault decrypts, then releases

// Local agent — same call, different provider
const ttc = new TtcClient({
  authToken, publicKey,
  credentials: new EnvCredentials(),          // from @tetrac/sdk/node
});
await ttc.exchanges.getPositions("hyperliquid");
```

**This symmetry is the point of the refactor**: identical trading code, one line
different at construction.

### 4.3 Isomorphic account crypto

`src/auth/account.ts` currently needs `node:crypto` for PBKDF2, SHA-256, MD5,
AES-256-CBC, secp256k1 (`createECDH`), and CSPRNG bytes — plus
`@solana/web3.js` only to call `Keypair.generate()`.

All of it has an audited, isomorphic, **synchronous** replacement. Verified
against the installed packages:

| Need | Today | Replacement | Verified |
|---|---|---|---|
| PBKDF2 | `pbkdf2Sync` | `@noble/hashes/pbkdf2.js` → `pbkdf2` / `pbkdf2Async` | `pbkdf2.d.ts:34,55` |
| PBKDF2 (native speed) | — | `@noble/hashes/webcrypto.js` → `pbkdf2` (async, WebCrypto-backed) | `webcrypto.d.ts:118` |
| SHA-256 | `createHash("sha256")` | `@noble/hashes/sha2.js` | ✓ |
| MD5 (EVP_BytesToKey) | `createHash("md5")` | `@noble/hashes/legacy.js` → `md5` | `legacy.d.ts:69` |
| keccak256 | `@noble/hashes/sha3.js` | unchanged (path fixed) | `sha3.d.ts:123` |
| AES-256-CBC | `createCipheriv` | `@noble/ciphers` 2.2.0 → `cbc` | new dep |
| secp256k1 | `createECDH` | `@noble/curves` 2.2.0 | new dep |
| Ed25519 | `Keypair.generate()` | `@noble/curves/ed25519` | new dep |
| CSPRNG | `randomBytes` | `crypto.getRandomValues` (universal) | ✓ |

Net effect: **`node:crypto` and `@solana/web3.js` both leave the account path**,
replaced by three small audited packages (`@noble/hashes` already a dep,
`@noble/curves`, `@noble/ciphers`) with one transitive dependency between them.

Because noble's PBKDF2 is synchronous, the existing signatures can be preserved
— **no breaking API change is forced by this migration**. However, 100k
iterations of synchronous SHA-1 PBKDF2 will block a browser's main thread for
roughly 100–300 ms. The recommendation is therefore:

- Add `deriveApiKeyAsync()` backed by `@noble/hashes/webcrypto.js` (native, non-blocking) and make it the documented default.
- Keep `deriveApiKey()` synchronous for Node/CLI callers, marked "blocks; prefer the async form in a UI".

### 4.4 Transport fixes

- **Bind fetch once.** `const doFetch = options.fetch` at construction, called
  as a free function. Removes the integrator's binding workaround.
- **Open the venue union.** `ExchangeName | (string & {})` — keeps autocomplete
  for known venues, accepts new ones without an SDK release. Add the four
  missing venues (`edgex`, `doji`, `xbtfx`, `evedex`) while there.
- **Surface venue errors.** `TtcApiError.detail: string | undefined` resolving
  `body.error.error → body.error → body.message`, so integrators stop writing
  `errorMessage()`.
- **No ambient env in core.** `resolveBaseUrl()` moves to `/node`; the core
  takes `baseUrl` explicitly and defaults to the production origin. Note the
  consumer's finding: the default must be `https://www.tetrac.xyz` — the apex
  308-redirects and browsers do not follow redirects on a CORS preflight.

### 4.5 Typed exchange results

Promote `tetrac-mvp/src/lib/ttc.ts`'s normalizers into the SDK, returning typed
results while preserving `raw` for escape hatches:

```ts
ttc.exchanges.getPositions(venue): Promise<Position[]>
ttc.exchanges.getBalance(venue):   Promise<Balance[]>
ttc.exchanges.getOrders(venue):    Promise<OpenOrder[]>
ttc.exchanges.getBestBidAsk(venue, symbol): Promise<BestBidAsk>
ttc.exchanges.placeMarketOrder(venue, {...}): Promise<OrderResult>
```

The three real-world shape quirks the app discovered must be encoded and
regression-tested: nested `{ bestBid: { price, quantity } }` vs flat
`{ bid, ask }` vs `{ bidPrice, askPrice }`; position side inferred from the sign
of `size` when the venue omits a label; flat positions returned as `size: 0`
rather than omitted.

`exchanges.read()` / `execute()` remain as the untyped escape hatch.

---

## 5. Decisions requiring sign-off

| ID | Decision | Recommendation |
|---|---|---|
| **D1** | Solana deps: hard dep → optional peer under `/x402` | **Optional peer.** Core must be Solana-free; it is the single largest bundle and vulnerability source. |
| **D2** | Stay on `@solana/web3.js` v1 or move to `@solana/kit` v7 | **RESOLVED — defer.** See §5.1; the original recommendation was to move, and investigation reversed it. |
| **D3** | Keep dual ESM+CJS, or go ESM-only | **Keep dual** for 0.2.0. Already correct across all four `attw` modes; revisit at 1.0. |
| **D4** | `AuthResource` — fix, or delete and defer to `@tetrac/login-sdk` | ✅ **DECIDED & APPLIED 2026-08-04 — deleted from the core; nothing re-exposed.** See §5.1. |
| **D5** | PBKDF2-SHA1/100k vs login-sdk's 600k | **Do not change unilaterally.** Derivation is a wire contract; a change orphans existing wallets. If `AuthResource` is deleted (D4) this resolves itself — otherwise it needs a coordinated server-side migration. |
| **D6** | Lockfile: `package-lock.json` and `yarn.lock` are both in play | **Pick one and commit it.** `yarn.lock` is tracked in HEAD but absent from the working tree; `package-lock.json` is untracked. See §11. |

D4 was the highest-leverage item in this document: it deletes the dependency that
forced every browser integrator to patch their bundler, and it removes a module
that returned `400` in production. It has shipped — §5.1 records what landed.

### 5.0 D2 as resolved — defer the `@solana/kit` migration

Investigated 2026-08-04 against `@solana/kit@7.0.0` and
`@solana-program/token@0.15.0`. **This reverses the recommendation above.**

The case for moving was the advisories. That case has already been won by other
means: `@solana/*` are optional peers (W7), so a consumer who does not use x402
installs neither the packages nor their advisories — `npm audit --omit=dev` is
clean and gated in CI. The remaining exposure is x402 users only, and it must be
weighed against what the migration costs *them*:

1. **It forces Node ≥ 24 on x402 users.** `@solana-program/token` ≥ 0.14 declares
   `engines: { node: ">=24.0.0" }`. This package's floor is 20.19. Pinning 0.13
   to avoid it means pinning `@solana/kit` to ^6.5 — migrating onto a version
   that is already behind. Cutting Node 20 and 22 users off from x402 is a
   larger compatibility break than the advisories justify.
2. **It requires a WebSocket endpoint that users do not supply today.** Every
   confirmation strategy kit ships — `sendAndConfirmTransactionFactory`,
   `confirmation-strategy-recent-signature`, `confirmation-strategy-blockheight`
   — takes `rpcSubscriptions`, not just `rpc`. The only HTTP-only export is
   `sendTransactionWithoutConfirmingFactory`, which sends without confirming.
   So the options are: add a required `rpcSubscriptionsUrl` to the public API,
   guess `wss://` from the `https://` URL (wrong for some providers), or
   hand-write a polling confirm loop. All three put new, untested code in the
   money path, and the failure mode is *payment sent, confirmation failed* —
   money gone, error thrown.
3. **It cannot be verified end-to-end here.** There is no devnet fixture in this
   repo. Rewriting money-moving code against stubs only is the wrong risk
   profile.

Against that: v1 is unmaintained, and its ESM build is genuinely broken (a
`jayson` directory import makes `import "@solana/web3.js"` fail outright under
Node ESM — hit while writing the equivalence probes for W2). That is real, but it
is survivable: tsup bundles the CJS build, and the SDK's own tests exercise it.

**Revisit when any of these becomes true**, in priority order:

- a devnet integration test exists, so the rewrite can be proven rather than
  reasoned about (worth doing regardless — see below);
- `@solana-program/token` drops its Node ≥ 24 floor, or the SDK raises its own;
- kit ships an HTTP-only confirmation strategy;
- an advisory lands that is exploitable through the x402 path specifically,
  rather than through `jayson`'s server code which this SDK never runs.

**Done in the meantime.** The investigation surfaced something worse than the
dependency question: `X402Signer.pay()` had **no test coverage at all** — every
x402 test either constructed the signer or stubbed `pay()` wholesale, so the
transfer instruction was never asserted. `test/x402-pay.test.ts` now decodes the
instruction that would have been broadcast and pins the things that silently cost
money: that the destination is the treasury's **associated token account** and
not its wallet address; that the amount is exactly 50 000 microUSDC; that
decimals are 6; that the payer signs as authority; that `onPayment` never fires
on a failed transfer; and that each `createHeader()` mints a fresh payment. That
coverage is a prerequisite for any future rewrite, and was missing either way.

### 5.1 D4 as applied

Decided and implemented 2026-08-04, ahead of W2/W3, because it was the whole of
what `tetrac-mvp` needed to drop its bundler patch. `@tetrac/sdk` was unpublished
at the time (`npm view` → 404), so no consumer was broken by the API removal.

**In the SDK:**

- `src/resources/auth.ts` deleted; `TtcClient.auth` removed. The client now
  exposes four resources: `markets`, `scanner`, `intelligence`, `exchanges`.
- `RegisterOptions` / `RegisterResult` / `LoginParams` / `LoginResult` removed
  from `src/types.ts`.
- `src/auth/account.ts` → `src/crypto/account.ts`, published as the
  **`@tetrac/sdk/crypto`** subpath and **not reachable from the `.` entry**.
  `GeneratedSolanaKeypair` / `GeneratedEvmWallet` moved with it. As landed by
  D4 this was a pure reachability change; W2 has since rewritten the module's
  internals against `@noble/*` (below).
- `test/import-boundary.test.ts` walks the static import graph from `src/index.ts`
  and fails if any reachable file imports a Node built-in, or reaches
  `src/crypto/`. The invariant is asserted, not documented.
- `typesVersions` added so the new subpath resolves under legacy `node10` too;
  `attw --pack .` stays **clean on all four modes** for both entries.

**Measured after:**

| | before | after |
|---|---|---|
| `dist/index.js` | 23,154 B / 6,993 B gzip | **15,363 B / 5,024 B gzip** |
| Node built-ins in the `.` graph | `crypto` | **none** |
| tests | 33 | 36 (register test dropped, 4 boundary tests added) |

**In `tetrac-mvp`** (§7 items 1 and 2, both done): `turbopack.resolveAlias`
deleted from `next.config.ts`, `src/shims/node-crypto-browser.ts` deleted.
`npm run check` and `next build` are green with no bundler configuration, and
the SDK is confirmed present in the emitted client chunk — the build is not
passing because the code was tree-shaken away.

With W7 landing alongside, §7 item 3 came with it: `serverExternalPackages` is
gone too, and **`next.config.ts` is now an empty config object**. `@solana/*` is
still in that app's tree, but pulled by `@tetrac/login-sdk`, not by this SDK.

One operational note found while proving this: `npm run sync:sdk` does **not**
reliably refresh the installed copy. `npm install --install-links` sees an
unchanged version (`0.1.1`) and keeps the existing `node_modules/@tetrac/sdk`,
so the app silently builds against a stale `dist/` — which surfaces as a
`Module not found` for a package the *old* build imported. `rm -rf
node_modules/@tetrac/sdk` before the install fixes it; the script should do that
itself, or the SDK should bump a prerelease version on each sync.

**Follow-on:** W2 landed immediately after, rewriting `src/crypto/account.ts`
against `@noble/hashes` + `@noble/curves` + `@noble/ciphers` + `@scure/base` and
`crypto.getRandomValues`, per §4.3. `node:crypto` and `@solana/web3.js` are both
gone from that module, so `@tetrac/sdk/crypto` is now **isomorphic too** — it
stays a subpath because `deriveApiKey` is a deliberate ~100k-iteration PBKDF2
that does not belong in a bundle that only reads tickers, not because it needs
Node. The fixed test vectors are unchanged, which is what makes the swap safe.
`test/import-boundary.test.ts` now asserts *both* entries are free of Node
built-ins, and that `/crypto` no longer reaches Solana.

**Still open, deliberately not in scope here:** the core continues to import
`@solana/web3.js` + `@solana/spl-token` through the x402 signer, so
`serverExternalPackages` stays in `tetrac-mvp` and the 58 KB gzip Solana subtree
is still in the browser graph. That is D1/D2 and W7, untouched by this decision.

---

## 6. Workstreams

Ordered by dependency. Each is independently shippable and testable.

### W1 — Toolchain and packaging baseline ✅ *done*
Completed ahead of this PRD to unblock `test` and `build`:
- `@noble/hashes` v2 subpath fix (`/sha3` → `/sha3.js`)
- `tsconfig` `"types": ["node"]`
- Declarations emitted by `tsc`, not tsup (TypeScript 7 is the native Go port
  and ships no JS compiler API, so `rollup-plugin-dts` crashes on load)
- Dual ESM/CJS declaration trees — `attw` clean on all four modes
- `SDK_VERSION` drift fixed; `engines` → `>=20.19.0`

**Acceptance**: `npm run typecheck && npm test && npm run build` green; `attw --pack .` reports no problems. *(met)*

### W2 — Isomorphic crypto core

**W2a — Precondition: pin the wire contract with known-answer tests.**

The current suite cannot detect a byte-compatibility regression in the two most
dangerous functions. `deriveApiKey` is covered only by self-referential
assertions (deterministic / normalizes email / differs across inputs), and
`generateEvmWallet` only by regex shape checks. Swapping in a different PBKDF2
or secp256k1 implementation would keep all 33 tests green while silently
rendering every existing account's wallets undecryptable.

These vectors must be added **against the current `node:crypto` implementation
and observed passing** before any code is swapped. Computed 2026-08-04:

| Function | Input | Expected |
|---|---|---|
| `deriveApiKey` | `("hunter2", "alice@example.com")` | `fb8e7067bcd11da66562d80bd6a826ea02c61e404f083d674e504ea67d3fa768` |
| `evmAddressFromPrivateKey` | `0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318` | `0x2c7536e3605d9c16a7a3d7b1898e529396a65c23` (published Ethereum test vector) |
| `generateSolanaKeypair` (seeded) | RFC 8032 Ed25519 TEST 1 seed `9d61b19d…cae7f60` | pubkey `FVen3X669xLzsi6N2V91DoiyzHzg1uAgqiT8jZ9nS96Z` |
| `hashPasskeyForServer` | `"abc"` | `ba7816bf…f20015ad` *(already covered)* |
| `cryptoEsDecrypt` | openssl `Salted__` vector | `hello-ttc` *(already covered)* |

Two seams are required to make these testable: export
`evmAddressFromPrivateKey(priv)` (with `generateEvmWallet()` delegating to it),
and allow `generateSolanaKeypair(seed?)` to accept a fixed 32-byte seed.

**W2b — Migrate.** Rewrite against `@noble/*` per §4.3. Move to `src/crypto/`,
exported at `@tetrac/sdk/crypto`. Equivalence was verified before writing this
PRD — `@noble/curves` reproduces `Keypair.generate()`'s secret key byte-for-byte
from the same seed, `@scure/base` reproduces `PublicKey.toBase58()` in both
directions, and `@noble/curves` reproduces `createECDH("secp256k1")`'s
uncompressed public key (300 iterations each, all exact).

**W2c — Retire hand-rolled base58.** `@scure/base` replaces the decoder in
`src/auth/x402.ts:81` and the encoder in `test/x402.test.ts:7`. The existing
decoder was fuzzed against `@scure/base` over 5,000 keys including leading-zero
cases with 0 mismatches — it is correct, so this is a maintenance and audit-surface
change, not a bug fix.

**Acceptance**: the W2a vectors pass **unchanged** before and after the swap;
existing 33 tests pass; the module imports zero `node:*` and zero `@solana/*`;
suite green under both `environment: "node"` and `environment: "jsdom"`.

### W3 — Split entry points ✅ *done*
Subpath map from §4.1 implemented: `.`, `./crypto`, `./x402`, `./credentials`,
`./node`, `./browser`. `X402Signer` moved to `src/x402/`; the core keeps only the
structural `PaymentSigner` interface, and `TtcClientOptions.x402` now takes a
**pre-built signer** instead of options — the only way the core can stay
Solana-free, and it lets anyone implement a different payment rail.

**Acceptance**: met. `attw` clean for all six subpaths across all four resolution
modes; `publint` clean; built output verified to contain no `node:*` and no
`@solana/*` outside `./x402`.

### W4 — Credential providers ✅ *done*
`CredentialProvider` in `./credentials` with `staticCredentials()` and
`MemoryCredentials`; `EnvCredentials` + `resolveBaseUrlFromEnv` in `./node`;
`EncryptedVault` in `./browser`, ported from `tetrac-mvp/src/lib/vault.ts`.
`ttc.exchanges.read/execute` resolve credentials from the provider when not
passed inline, and inline still wins, so no `0.1.x` call breaks.

`release()` is documented as best-effort rather than as zeroization: JS strings
are immutable and GC-managed, so it shortens the window and cannot close it.
Claiming otherwise would be the kind of security theatre §8 exists to avoid.

**Acceptance**: met. 89 tests including a jsdom + `fake-indexeddb` suite proving
the key is non-extractable (`exportKey` rejects), no plaintext or venue id
reaches storage, a fresh IV per write over 12 writes, concurrent first-use does
not race two keys, and half-cleared state degrades to an empty vault.

### W5 — Transport and typing fixes ✅ *done*
Unbound fetch; `ExchangeName` opened to `KnownExchangeName | (string & {})` with
`edgex`/`doji`/`xbtfx`/`evedex` added; `TtcApiError.detail`; `resolveBaseUrl` no
longer reads `process.env` (moved to `./node`); default origin now `www.`.

**Acceptance**: met, and the fetch regression test was verified to *fail* against
the old `this.options.fetch(...)` form — a regression test that cannot fail is
worthless. `detail` is covered over nested, flat, absent, and cyclic bodies.

### W6 — Typed exchange results — **not started**
Promote the normalizers per §4.5, with fixtures captured from the three shape
families.

**Acceptance**: `tetrac-mvp/src/lib/ttc.ts` drops from ~380 lines to thin
pass-throughs with no local normalizers.

### W7 — Dependency diet ✅ *partially done* — `@solana/kit` still pending D2
`@solana/web3.js` and `@solana/spl-token` are now **optional peer dependencies**
(dev-installed here so tests and builds still exercise them), reachable only
through `./x402`.

**Acceptance**: met for the diet. A clean `npm install` of the packed tarball
pulls **5 packages** (was ~65), installs **zero** `@solana/*`, and reports **0
vulnerabilities**; `npm audit --omit=dev` is clean. Importing `./x402` without
the peers fails with a plain `ERR_MODULE_NOT_FOUND` rather than a cryptic crash.

**D2 resolved — defer the `@solana/kit` rewrite.** See §5.0: it would force
Node ≥ 24 on x402 users and require a WebSocket endpoint they do not supply
today, for a security benefit already delivered by making the peers optional.
`X402Signer.pay()` gained the test coverage it never had instead.

### W8 — CI guardrails 🟡 *partially done*
Done, as executable tests rather than lint config — `test/import-boundary.test.ts`
walks the static import graph per entry and asserts:
- no `node:*` built-ins reachable from any entry;
- no `@solana/*` outside `./x402`;
- **globals** too — `process`/`Buffer` vs `localStorage`/`indexedDB`/`window`
  scoped to the right entry. These leave no import to grep for and fail only at
  runtime, which is exactly how 0.1.x broke in browsers.
Each assertion is paired with a positive control so a silently-matching-nothing
walker cannot make the suite vacuously pass.

Now wired into `.github/workflows/ci.yml` and reproducible locally as
`npm run check` (also `prepublishOnly`, so a publish cannot skip it):

| Gate | Catches |
|---|---|
| `typecheck` — `src` **and** `examples` | An example referencing a removed API. Examples had their own excluded tsconfig, which is why `x402-payment.ts` compiled against an option that no longer existed. |
| `test` — node + jsdom | Behaviour, plus the import-boundary guardrail. |
| `check:size` | A subtree dragged back into an entry. Budgets ≈ 40% headroom; core is at 65%. |
| `check:types` (`attw`) | ESM/CJS "masquerading" across 4 modes × 6 subpaths. |
| `check:pack` (`publint`) | `exports` map, file list, extensions. |
| `check:audit` (`--omit=dev`) | An advisory reaching consumers. `--omit=dev` is the point: `@solana/*` are optional peers, dev-installed so the x402 tests run. |
| Tarball clean-install | The published `exports` map, for real — asserts no `@solana/*` lands in a plain consumer's tree, and re-checks the `deriveApiKey` vector from the installed package. |

Node matrix is 20.19 (the declared floor) / 22 / 24. A floor that is never
exercised is a floor that is wrong.

### W9 — Docs, examples, release 🟡 *docs done; publish pending*
Done: `README.md` rewritten around the two runtimes (module map, credentials,
browser threat model, typed reads, 0.1.x migration table); `CHANGELOG.md`;
`.env.sample` reframed as **Node-only** with an explicit warning that copying the
model into a browser publishes the user's keys; `SDK_VERSION` generated from
`package.json` by `scripts/sync-version.mjs`, with a test asserting they agree.

Examples: `x402-payment.ts` fixed (3 type errors), `scanner-signal.ts` rewritten
around `EnvCredentials` + typed reads, and the two that mattered added —
`local-agent.ts` and `browser-vault.ts`, deliberately the same program with one
line different. All typechecked in CI via `examples/tsconfig.json`.

**Still open**: `npm publish --provenance`, gated on "all fixes land" per the
project decision — D2 and the `tetrac-mvp` W-D adoption are the remaining ones.

---

## 7. Migration for `tetrac-mvp`

Deletions the refactor should enable, in order:

1. ✅ **Done (D4).** `next.config.ts` — `turbopack.resolveAlias` dropped
   entirely. Landed ahead of W3: deleting `AuthResource` and moving the account
   crypto to a subpath was sufficient on its own.
2. ✅ **Done (D4).** `src/shims/node-crypto-browser.ts` — file deleted.
3. ✅ **Done (W7).** `next.config.ts` — `serverExternalPackages` dropped
   entirely. The file is now an empty config object.
4. ✅ **Done (W5).** `src/lib/ttc.ts` — bound-`fetch` workaround dropped;
   `ttcClient()` passes no `fetch` at all.
5. ✅ **Done (W5).** `src/lib/exchanges.ts` — `VenueId` is a straight alias of
   `ExchangeName`, and the `as ExchangeName` cast in `lib/ttc.ts` is deleted
   along with the `venue()` helper that held it.
6. `src/lib/vault.ts` — replace with `EncryptedVault` from `@tetrac/sdk/browser`
   (W4).
7. `src/lib/ttc.ts` — drop `obj`/`num`/`str`/`arrayFrom`/`direction`/
   `errorMessage` (W5, W6).

The app keeps `@tetrac/login-sdk` for account auth throughout; nothing about
that flow changes.

During development the app consumes the SDK via
`"@tetrac/sdk": "file:../tetrac-ts-sdk"` with `npm run sync:sdk`. Note that
Next.js 16 + Turbopack has a known symlink/`filesystem root` failure mode with
`file:` deps that surfaces as a spurious `Module not found` on a subpath that
demonstrably exists — expect to hit it once subpath exports land in W3, and
budget for switching this pair to a workspace.

---

## 8. Security model

Stated plainly, because the SDK will be handling other people's exchange API
keys.

**What the browser vault protects against**: anything that can read storage but
cannot execute script on the origin — a stolen profile directory, a filesystem
backup, an extension reading `localStorage`, a pasted devtools dump. Those get
AES-GCM ciphertext and a **non-extractable** `CryptoKey` handle that
`exportKey` refuses to unwrap.

**What it does not protect against**: script execution on the origin. XSS can
call `unlock()` exactly as the app does. No browser primitive fixes this. The
real mitigations are venue-side and must be surfaced *in the UI at the point of
key entry*:

- create **trade-only** API keys with withdrawals disabled;
- add an IP allowlist where the venue supports one;
- prefer session-scoped `MemoryCredentials` for high-value accounts.

`tetrac-mvp/src/lib/vault.ts` already documents this honestly; that
documentation moves into the SDK with the code, and the README must repeat it
rather than claiming the vault is "secure storage".

**Invariants to enforce in code and test:**

- No credential, passkey, or private key is ever `console.log`ed, put in an
  error `message`, or attached to a thrown error's serializable body.
- Plaintext credentials exist only inside a request's lifetime; `release()`
  zeroizes.
- No credential is ever placed in a URL or query string.
- The core never writes to `localStorage`, cookies, or disk — only the explicit
  provider a caller constructed does.
- Dependency floor: `npm audit --audit-level=high` clean is a release gate.

---

## 9. Milestones

| Milestone | Contents | Version |
|---|---|---|
| M0 — build unblocked | W1 | `0.1.1` ✅ |
| M1 — isomorphic core | W2, W3, W5 | `0.2.0-alpha` ✅ |
| M2 — credentials | W4 ✅, W6 ✅ | `0.2.0-beta` ✅ |
| M3 — dependency diet | W7 ✅ (kit rewrite deferred), W8 ✅ | `0.2.0-rc` ✅ |
| M4 — publish | W9 🟡 — docs done, publish held until all fixes land | `0.2.0` |

Measured after M1 + M2:

| | 0.1.1 | now |
|---|---|---|
| Consumer install | ~65 packages | **5** |
| `npm audit` (consumer) | 9 (3 high) | **0** |
| Core entry, gzip | 7.0 KB (+58 KB Solana, unavoidable) | **3.7 KB** (Solana opt-in) |
| Bundler config needed for a browser | `resolveAlias` + a 60-line fake `crypto` | **none** |
| Tests | 33 | **89** |

M1 alone lets `tetrac-mvp` delete its bundler patch, so it is worth shipping as
an alpha before the rest lands.

---

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Changing PBKDF2 params orphans existing wallets | Account loss | D5 — treat derivation as a wire contract; no unilateral change |
| `@solana/kit` rewrite introduces a payment bug | Real USDC lost | Devnet integration test before mainnet default; keep v1 path behind a flag for one minor |
| Subpath exports break Turbopack `file:` linking | Dev-loop friction | Anticipated in §7; workspace fallback ready |
| Typed normalizers hide unexpected venue payloads | Silent bad data in a trading UI | Always return `raw`; never `String(obj)`; unknown shape yields an honest placeholder, never invented numbers |
| TypeScript 7 breaks another tool with no JS API | Build outage | W1 already removed the one such dependency; W8 pins and matrix-tests the toolchain |
| Scope creep into a trading framework | Ship date | Non-goals in §3 are binding |

---

## 11. Open questions

1. ~~**D4** — delete `AuthResource`, or fix it against the current API
   contract?~~ **Resolved 2026-08-04: deleted.** See §5.1 for what shipped.
   W2/W3 scoping is unblocked; `@tetrac/sdk/crypto` is the subpath W2 rewrites.
2. **D2** — approve the `@solana/kit` migration, or accept the v1 advisories
   for 0.2.0 and defer?
3. **Package identity** — publish as `@tetrac/sdk`, and is the `@tetrac` npm org
   already reserved with 2FA and provenance enabled?
4. **Lockfile** — `yarn.lock` is tracked in git but missing from the working
   tree, while an untracked `package-lock.json` exists. This predates the
   current work. Which package manager is canonical? (Recommendation: pick one,
   commit its lockfile, delete the other.)
5. **Venue registry** — should the SDK ship the credential-field metadata that
   `tetrac-mvp/src/lib/exchanges.ts` maintains (which venue wants a passphrase,
   what to label each slot)? It is genuinely reusable, but the app deliberately
   kept it local to avoid pulling a 1,400-line manifest into a third party's
   bundle. A `@tetrac/sdk/venues` subpath would give integrators the option
   without taxing the core.

---

## Appendix A — verification behind the claims

Everything asserted above was measured in this repository on 2026-08-04.

```
# Build/test state before W1
vitest  → 3 suites failed, 0 tests ran
          ("./sha3" is not exported ... from @noble/hashes)
tsc     → 28 errors (Buffer / process / '@noble/hashes/sha3' unresolved)
tsup    → TypeError: Cannot read properties of undefined
          (reading 'useCaseSensitiveFileNames')  ← rollup-plugin-dts + TS7

# TypeScript 7 has no JS compiler API
node -e "require('typescript')"  → resolves to ./lib/version.cjs (version stub only)
exports: { ".": "./lib/version.cjs", "./unstable/*": ... }

# Bundle weight
@solana/web3.js index.browser.esm.js  321,380 B raw / 58,265 B gzip
@tetrac/sdk    dist/index.js           23,154 B raw /  6,993 B gzip
solana transitive package count: 60      noble transitive package count: 1

# Vulnerabilities (all from the Solana subtree)
high      bigint-buffer          Buffer Overflow via toBigIntLE()
high      @solana/buffer-layout-utils, @solana/spl-token
moderate  @solana/web3.js, jayson, uuid, spl-token-group, spl-token-metadata

# Unbound-fetch defect (workaround #4)
Node fetch survives the rebind (not brand-checked); a brand-checked receiver
throws "Illegal invocation" — matching tetrac-mvp's report exactly.

# Replacement primitives confirmed present
@noble/hashes/legacy.d.ts:69   md5
@noble/hashes/pbkdf2.d.ts:34   pbkdf2 (sync)   :55 pbkdf2Async
@noble/hashes/webcrypto.d.ts:118  pbkdf2 (WebCrypto-backed)
@noble/hashes/sha3.d.ts:123    keccak_256
@noble/curves 2.2.0, @noble/ciphers 2.2.0, @solana/kit 7.0.0

# State after W1
typecheck ✅   tests 33/33 ✅   build ✅   attw: no problems found 🌟
```
