# Exchange credentials

Exchange API keys are separate from client [authentication](./authentication.md).
They can be passed inline per call, or resolved from a **`CredentialProvider`** —
the one line that differs between a server agent and a browser app:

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
override the provider for a single call — which is what `testConnection`-style
probes want, since the user has not saved those keys yet.

When neither inline credentials nor a provider can supply keys for a venue, the
call fails with a `TtcConfigError` naming that venue — rather than sending an
empty key and getting an opaque signature error back from the exchange.

## Browser key storage — read this before shipping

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

## Writing your own provider

`CredentialProvider` is two methods, one of them optional — implement it against
a secrets manager, a backend proxy, or a hardware-backed store:

```ts
import type { CredentialProvider } from "@tetrac/sdk/credentials";

interface CredentialProvider {
  get(exchange: ExchangeName): Promise<ExchangeCredentials | null>;
  release?(exchange: ExchangeName): void;
}
```

`get` is async so an implementation can decrypt, prompt, or hit a keychain at
call time rather than holding plaintext for the life of the process. **Return
`null` rather than throwing** when nothing is stored for a venue — the caller
turns that into a `TtcConfigError` naming the venue.

`release` is called once the request that used the credentials has finished, so
a caching implementation can drop plaintext. It is best-effort by nature:
JavaScript strings are immutable and garbage collected, so this shortens the
window a key sits in memory; it does not close it.

## Related

- [environment variables](./configuration.md#environment-variables-node) — what
  `EnvCredentials` reads
- [examples/local-agent.ts](../examples/local-agent.ts) and
  [examples/browser-vault.ts](../examples/browser-vault.ts) — the same program,
  one line different
