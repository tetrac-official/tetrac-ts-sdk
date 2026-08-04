# Migrating from 0.1.x to 0.2

| Was | Now |
| --- | --- |
| `import { X402Signer } from "@tetrac/sdk"` | `import { X402Signer } from "@tetrac/sdk/x402"` |
| `new TtcClient({ x402: { keypair, rpcUrl } })` | `new TtcClient({ x402: new X402Signer({ keypair, rpcUrl }) })` |
| `@solana/*` installed automatically | optional peers — install them only for x402 |
| `import { deriveApiKey } from "@tetrac/sdk"` | `from "@tetrac/sdk/crypto"` |
| `ttc.auth.register()` / `ttc.auth.login()` | [`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk) — see [authentication.md](./authentication.md#getting-an-account) |
| `fetch: (i, n) => globalThis.fetch(i, n)` workaround | delete it |
| bundler alias for `crypto` + a fake module | delete it |
| `id as ExchangeName` casts | delete them — the union is open now |
| Node ≥ 18 | Node ≥ 20.19 |

Everything else is source-compatible. Credentials passed inline to
`ttc.exchanges.*` still work exactly as before, and still win over a provider
when both are present.

## What changed underneath

0.2 split one package into an isomorphic core plus opt-in subpaths, so the main
entry reaches no Node built-in, no `@solana/*`, and no runtime global. That is
what removes the bundler configuration every browser integrator previously
needed — the details are in [architecture.md](./architecture.md).

The two migrations worth understanding rather than mechanically applying:

- **x402 is now a signer instance you construct.** The core cannot import
  `@solana/web3.js`, so it cannot build one for you. It accepts anything matching
  `PaymentSigner` — see
  [authentication.md](./authentication.md#paying-through-something-other-than-a-solana-keypair).
- **`ttc.auth` was removed, not repaired.** It could not succeed against
  production: it posted the pre-`login-sdk` payload shape and got
  `400 publicKey required`. Move to `@tetrac/login-sdk`.

## Optional, but worth adopting

Credential providers ([credentials.md](./credentials.md)) replace threading
`apiKey` / `apiSecret` through every call. Inline credentials are not deprecated,
but a provider is what makes the same trading code run in a browser and in a
local agent.
