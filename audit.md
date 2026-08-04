# Security Audit — `@tetrac/sdk`

**Version**: 0.1.0  
**Date**: 2026-06-18  
**Scope**: All source files in `src/`

---

> ## Addendum — 2026-08-04 (PRD 001, decision D4)
>
> This audit describes 0.1.0 and is kept as written. Two changes since then move
> the code it cites:
>
> - **`AuthResource` was deleted** (`src/resources/auth.ts`). It posted the
>   pre-`login-sdk` payload shape and could not succeed against production.
>   Account registration and login are now served by `@tetrac/login-sdk`, which
>   is outside this audit's scope. Every finding and note anchored to
>   `src/resources/auth.ts` describes code that no longer exists.
> - **`src/auth/account.ts` moved to `src/crypto/account.ts`**, reachable only
>   via the `@tetrac/sdk/crypto` subpath. Read the two Low findings below
>   (PBKDF2-SHA1, EVP_BytesToKey/MD5) against that path.
>
> **The implementation of that module has since been rewritten (PRD 001, W2)**
> and now warrants a fresh review. `node:crypto` and `@solana/web3.js` were
> replaced by `@noble/hashes`, `@noble/curves`, `@noble/ciphers`, `@scure/base`,
> and `crypto.getRandomValues`, making the module isomorphic. The **wire formats
> are unchanged and pinned by fixed test vectors**, three of which are published
> independently of this project — so the findings below, which are about the
> schemes rather than the implementation, are unaffected. What a re-audit should
> cover is the new surface: CSPRNG sourcing via `crypto.getRandomValues`, the
> `@noble` / `@scure` supply chain, and the absence of `Buffer` zeroization
> semantics that `node:crypto` never gave us either.
>
> Both Low findings stand, and their recommendation is now **explicitly
> declined** for this package: derivation is a wire contract shared with the
> Tetrac web client and Rust CLI, and this SDK is no longer the component that
> registers accounts. Changing the parameters here would orphan existing
> wallets without changing what any live account uses. `@tetrac/login-sdk`
> already derives at 600k iterations for accounts it creates.

---

## What was reviewed

- **Auth & wallet generation**: PBKDF2 key derivation, AES-256-CBC encryption, Ed25519 + secp256k1 wallet generation (`src/auth/account.ts`, `src/resources/auth.ts`)
- **x402 micropayment flow**: On-chain USDC transfer, payment header construction, keypair handling (`src/auth/x402.ts`, `src/auth/index.ts`)
- **HTTP transport**: Request building, timeout handling, error mapping, auth header injection (`src/http.ts`, `src/client.ts`)
- **Exchange credential flow**: API key forwarding for trade execution (`src/resources/exchanges.ts`)
- **Configuration & secrets**: Env var handling, `.gitignore`, `.npmignore` (`src/config.ts`, `.env.sample`, `.gitignore`)
- **Error handling**: Full error hierarchy, response parsing (`src/errors.ts`)

---

## Security-positive design decisions

| Practice | Location |
|---|---|
| **Client-side wallet encryption** — private keys are AES-256-CBC encrypted before leaving the machine during registration. The server never sees plaintext secrets. | `src/resources/auth.ts:63-73` |
| **Zero persistent storage** — the SDK never writes to disk, localStorage, or cookies. Secrets are returned to the caller, who must persist them. | — |
| **Session auth prevents accidental spending** — if both session and x402 are configured, session auth wins, avoiding surprise $0.05 payments. | `src/client.ts:73-77` |
| **Token rotation** — each `register`/`login` invalidates the prior token server-side (single `auth:<pubkey>` slot per account). | `src/resources/auth.ts:76-77` (comments) |
| **`skipAuth` on auth endpoints** — `/api/auth/*` requests never attach session tokens or trigger x402 payments. | `src/http.ts:67` |
| **Typed error hierarchy** — no credential leakage in error messages; network errors are generic. | `src/errors.ts` |
| **Timeout + AbortController** — properly chained to caller-provided signals, prevents hanging requests. | `src/http.ts:70-75` |
| **No logging** — SDK doesn't log requests or responses, preventing accidental secret exposure. | — |

---

## Findings

### 🔴 Critical / High

None found.

---

### 🟡 Low — PBKDF2-SHA1 instead of SHA-256/512

`deriveApiKey` uses **PBKDF2-HMAC-SHA1** with 100,000 iterations.

```typescript
// src/auth/account.ts:38-46
export function deriveApiKey(passkey: string, email: string): string {
  return pbkdf2Sync(
    Buffer.from(passkey, "utf-8"),
    Buffer.from(email.toLowerCase().trim(), "utf-8"),
    100_000,
    32,
    "sha1",
  ).toString("hex");
}
```

**Impact**: SHA1 remains acceptable in HMAC mode (collisions don't weaken key derivation). However, OWASP recommends SHA-256 and ≥600k iterations for new designs. The derived key encrypts wallet blobs (which are additionally protected by AES-256), so practical risk is low.

**Recommendation**: Upgrade to PBKDF2-SHA256 with ≥600k iterations. This would require coordinating with the Tetrac web client and Rust CLI to maintain cross-compatibility.

---

### 🟡 Low — EVP_BytesToKey with MD5 (single-iteration)

The CryptoES-compatible encryption uses OpenSSL's EVP_BytesToKey scheme with **single-iteration MD5**:

```typescript
// src/auth/account.ts:86-91
function evpBytesToKey(password: Buffer, salt: Buffer): { key: Buffer; iv: Buffer } {
  const md5 = (buf: Buffer) => createHash("md5").update(buf).digest();
  const d1 = md5(Buffer.concat([password, salt]));
  const d2 = md5(Buffer.concat([d1, password, salt]));
  const d3 = md5(Buffer.concat([d2, password, salt]));
  return { key: Buffer.concat([d1, d2]), iv: d3 };
}
```

**Impact**: MD5 is cryptographically broken, and the single iteration provides minimal key stretching. AES-256-CBC provides confidentiality, but there is no authentication (MAC). A padding oracle attack is theoretically possible, though unlikely without a network oracle. This scheme is required for cross-compatibility with the Tetrac web client and Rust CLI.

**Recommendation**: If compatibility constraints allow, replace with an authenticated encryption scheme (AES-GCM or AES-CBC + HMAC) and a modern KDF. Otherwise, document this as an accepted compatibility trade-off.

---

### 🟡 Low — Custom base58 decoder

The x402 module implements a custom base58 decoder instead of using the well-audited `bs58` package:

```typescript
// src/auth/x402.ts:81-105
function base58Decode(input: string): Uint8Array {
  const map = new Map<string, number>();
  for (let i = 0; i < B58_ALPHABET.length; i++) map.set(B58_ALPHABET[i]!, i);
  // ... manual base58 decoding
}
```

**Impact**: Custom base encoders are a common source of subtle bugs. The implementation appears correct based on test coverage (`test/x402.test.ts:45-54`), but using a battle-tested library reduces audit surface.

**Recommendation**: Replace with the `bs58` package (already an indirect dependency of `@solana/web3.js`).

---

### ℹ️ Informational — `.env.sample` not gitignored

```
# .gitignore
.env
.env.*
!.env.sample
```

The `.env.sample` file is explicitly **included** in git tracking. If a user fills credentials directly into `.env.sample` (ignoring the README's `cp .env.sample .env` instruction), those secrets would be committed.

**Impact**: Low — the template ships with all values blank, and the README instructs users to copy to `.env`. Adding a shell guard (e.g., `exit 1` if vars are non-empty) at the top of `.env.sample` could provide defense in depth.

**Recommendation**: Consider adding a pre-commit hook or CI check that rejects `.env.sample` modifications beyond the template.

---

### ℹ️ Informational — x402 secret key lifetime in memory

`SOLANA_SECRET_KEY` / the `keypair` option remains in process memory as a `Keypair` instance for the `X402Signer` lifetime:

```typescript
// src/auth/x402.ts:150
this.keypair = resolveKeypair(options.keypair);
```

**Impact**: Standard practice in Node.js SDKs. No in-memory encryption or explicit zeroing of buffers after use. If the process runs in a multi-tenant or serverless environment where memory dumps are a concern, the key could leak.

**Recommendation**: Explicitly zero the raw secret key bytes after constructing the `Keypair` object, and document the memory lifetime for users.

---

## Attack surface

| Vector | How the SDK handles it |
|---|---|
| **Compromised Tetracserver** | Cannot read wallet private keys (encrypted client-side with AES-256). Can see exchange API credentials passed in POST body over TLS. |
| **x402 payment replay** | Server-side signature deduplication prevents this. Each payment is a unique on-chain transaction. |
| **MITM / bad TLS** | Standard HTTPS only; no certificate pinning. `TTC_BASE_URL` env var allows `http://` for local dev; production default is `https://tetrac.xyz`. |
| **Timing attack on passkey** | PBKDF2 is constant-time by construction against the passkey input. |
| **Supply chain** | 3 runtime dependencies (`@noble/hashes`, `@solana/web3.js`, `@solana/spl-token`) — all well-audited and widely used. |
| **Accidental trade execution** | SDK provides no paper/dry-run toggle, but TSDoc and README both carry explicit warnings. |

---

## Dependencies

| Package | Version | Notes |
|---|---|---|
| `@noble/hashes` | ^1.8.0 | Well-audited cryptography (keccak-256 for EVM addresses) |
| `@solana/web3.js` | ^1.95.8 | Official Solana SDK (Ed25519 key generation, transactions, RPC) |
| `@solana/spl-token` | ^0.4.9 | Official Solana SPL token library (USDC transfers) |

Build/dev tools (`tsup`, `typescript`, `vitest`) are standard and included only in `devDependencies`. Solana packages are marked as `external` in tsup — they remain runtime peer deps and are not bundled.

---

## Verdict

**No critical or high-severity issues found.**

The SDK is well-architected for its domain. The strongest design decision is client-side wallet encryption — the Tetracserver is a storage proxy for encrypted blobs, not a custodian of plaintext keys. The crypto choices (PBKDF2-SHA1, EVP-MD5) are driven by cross-client compatibility rather than neglect. The three low-severity findings are standard compatibility trade-offs that should be revisited if and when the protocol can be upgraded across all Tetrac clients.
