# Architecture

The package is one isomorphic core plus opt-in subpaths. Nothing runtime-specific
is reachable from the main entry, which is what removes the bundler config.

| Import | Runtime | Contents | gzip | budget |
| --- | --- | --- | --- | --- |
| `@tetrac/sdk` | anywhere | `TtcClient`, resources, errors, types | 5.1 KB | 7.8 KB |
| `@tetrac/sdk/credentials` | anywhere | `CredentialProvider`, `MemoryCredentials`, `staticCredentials` | 0.1 KB | 1.0 KB |
| `@tetrac/sdk/browser` | browser | `EncryptedVault` — AES-GCM at rest, non-extractable key | 2.1 KB | 3.9 KB |
| `@tetrac/sdk/node` | Node | `EnvCredentials`, `resolveBaseUrlFromEnv` | 0.7 KB | 1.5 KB |
| `@tetrac/sdk/crypto` | anywhere | account key derivation + CryptoES decryption | 1.5 KB | 2.9 KB |
| `@tetrac/sdk/x402` | anywhere | `X402Signer` — needs the Solana optional peers | 1.3 KB | 2.9 KB |

Sizes are measured by `npm run check:size`, which fails CI if an entry exceeds
its budget — the core's size is the product, not a vanity metric.

Two rules hold this together, and both are asserted by
[`test/import-boundary.test.ts`](../test/import-boundary.test.ts) rather than left
to discipline:

1. **The core reaches no Node built-in and no `@solana/*`.** A single re-added
   import would put the bundler workaround back on every integrator.
2. **Runtime globals stay in their own subpath** — `process`/`Buffer` only under
   `/node`, `localStorage`/`indexedDB` only under `/browser`. These leave no
   import to grep for and fail only at runtime, which is exactly how ≤ 0.1.1
   broke in browsers.

The subpaths are additive: importing `/browser` in a browser app does not pull
`/node` into the bundle, and neither can pull in `/x402`. A consumer who only
reads market data ships the 5 KB core and nothing else.

## Why `X402Signer` is an instance, not a client option

`TtcClient` takes a pre-built signer because constructing one requires
`@solana/web3.js` — 58 KB gzipped across 60 transitive packages, and every open
advisory in this project's tree. Naming the concrete class in the core would make
all of that mandatory for the majority of users, who authenticate with a session
and never make a payment. The core only knows the structural interface:

```ts
interface PaymentSigner { createHeader(): Promise<string> }
```

Implement it yourself to pay through a different rail, a custodial service, or a
stub in tests. See [authentication.md](./authentication.md#x402-micropayment-auth-pay-per-call).

## Related

- [development.md](./development.md) — how the two declaration trees are built,
  and what the import-boundary guardrail does when it fails
- [configuration.md](./configuration.md) — every client option
