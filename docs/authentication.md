# Authentication

Two ways to authenticate a `TtcClient`, and they are independent:

| Mode | You need | Cost |
| --- | --- | --- |
| **Session** | A Tetracaccount's `authToken` + `publicKey` | Free |
| **x402** | A funded Solana wallet | $0.05 USDC per paid call |

If both are configured, **session auth wins** — it is free, so there is no reason
to pay.

Exchange API keys are a separate concern from either of these; see
[credentials.md](./credentials.md).

## Getting an account

**Account registration and login live in
[`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk), not here.**
This SDK consumes the session it mints:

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

## Session auth (registered Tetracusers)

Pass your session token and the Solana public key tied to it. They are sent as
the `ttc-auth-token` and `ttc-public-key` headers.

```ts
import { TtcClient } from "@tetrac/sdk";

const ttc = new TtcClient({
  authToken: process.env.TTC_TOKEN!,
  publicKey: process.env.TTC_PUBKEY!,
});

const news = await ttc.intelligence.news();
console.log(news.items[0]?.title);
```

Tokens expire after 24h. A request made with an expired one fails with
`TtcAuthError` (401) — see [errors.md](./errors.md).

## x402 micropayment auth (pay-per-call)

No account needed. Each paid endpoint costs **$0.05 USDC on Solana mainnet**. The
signer sends the on-chain payment to the Tetractreasury and attaches the proof in
the `x-x402-payment` header — you provide a funded keypair and an RPC.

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
> request. The wallet needs USDC plus a little SOL for network fees.

Use `onReceipt` on the client to observe the server's `x-x402-receipt` header, and
`onPayment` on the signer to observe what you spent. A payment that fails to send
or confirm raises `TtcPaymentError`; a payment the server rejects comes back as
`TtcPaymentRequiredError` (402).

For the full `X402Signer` option list — custom `payTo`, `asset`, `amount`,
`commitment`, or a pre-built `Connection` — see
[configuration.md](./configuration.md#x402signer-options).

### Paying through something other than a Solana keypair

`TtcClient` never names `X402Signer`; it only knows the structural interface:

```ts
interface PaymentSigner { createHeader(): Promise<string> }
```

Anything with that shape works — a custodial signing service, a different payment
rail, or a stub that returns a fixed header in tests. The reasoning behind that
boundary is in [architecture.md](./architecture.md#why-x402signer-is-an-instance-not-a-client-option).

## Related

- [credentials.md](./credentials.md) — exchange API keys, which are separate from
  both auth modes above
- [crypto.md](./crypto.md) — recovering a wallet secret from a stored blob
- [configuration.md](./configuration.md) — every client and signer option
