# Configuration

## `TtcClient` options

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

### The default origin has a `www.`, deliberately

The apex `tetrac.xyz` answers with a 308 to the www host, and browsers do not
follow redirects on a CORS preflight — so an apex default fails every
cross-origin request before it is sent. Harmless on a server, fatal in a browser.
Do not "tidy" it away.

### You do not need to pass `fetch` in a browser

Versions ≤ 0.1.1 invoked it as `this.options.fetch(…)`, which rebinds `this` and
makes the browser's brand-checked native `fetch` throw `Illegal invocation`;
integrators worked around it with `fetch: (i, n) => globalThis.fetch(i, n)`.
Fixed, and covered by a regression test. Delete the workaround if you have one.

Pass `fetch` only when you actually want to intercept — a retrying wrapper, a
proxy agent, a recorded fixture in tests.

## `X402Signer` options

From `@tetrac/sdk/x402`:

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

`payTo`, `asset`, and `amount` exist for testing against a different facilitator.
Changing them against production means paying the wrong address or the wrong
amount, and the request is rejected.

## Environment variables (Node)

`.env` is a server-side concept and lives behind `@tetrac/sdk/node`. In a browser
there is no `.env`, and `NEXT_PUBLIC_*` would publish your users' keys to every
visitor — use a [credential provider](./credentials.md) instead.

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

## Related

- [authentication.md](./authentication.md) — what `authToken` / `x402` actually do
- [architecture.md](./architecture.md) — why the Solana signer is constructed by you
