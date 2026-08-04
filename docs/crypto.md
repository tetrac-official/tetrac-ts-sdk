# Account crypto — `@tetrac/sdk/crypto`

Registration and login live in
[`@tetrac/login-sdk`](https://www.npmjs.com/package/@tetrac/login-sdk)
([why](./authentication.md#getting-an-account)), but the derivation and
encryption primitives ship here behind an explicit subpath. They are
byte-compatible with the Tetracweb client and Rust CLI (PBKDF2-SHA1 apiKey,
SHA-256 passkey hash, CryptoES/OpenSSL-EVP AES-256-CBC, Ed25519 + secp256k1
wallets), so a CLI, a server, or a browser can recover a wallet secret from a
blob it already holds:

```ts
import { cryptoEsDecrypt, deriveApiKey } from "@tetrac/sdk/crypto";

const apiKey = deriveApiKey(passkey, email);
const solanaSecretHex = cryptoEsDecrypt(storedEncryptedPrivateKey, apiKey);
```

The `apiKey` is derived, never stored: `PBKDF2(passkey, email)`. It is the only
thing that opens the wallet blobs, and the server never sees it. `encryptedPrivateKey`
is the field name on each wallet in the account record — CryptoES ciphertext
starts `U2FsdGVkX1…`, which is base64 for OpenSSL's `Salted__` header.

Worked example: [account-crypto.ts](../examples/account-crypto.ts).

## Isomorphic, and why it is a separate subpath

Built on audited `@noble/*` primitives plus `crypto.getRandomValues` — it runs in
a browser, Node, Deno, Bun, or an edge runtime unmodified. It is a separate
subpath because most consumers never need it, **not** because it needs Node:
`deriveApiKey` is a deliberate ~100k-iteration PBKDF2 and does not belong in a
bundle that only reads tickers. `test/import-boundary.test.ts` asserts that
neither entry can reach a Node built-in.

It is also synchronous and takes a few hundred milliseconds — in a UI, run it in
a worker or off the interaction path.

## ⚠️ Derivation parameters are a wire contract

`@tetrac/login-sdk` derives at `securityLevel: 2` (600k PBKDF2 iterations) while
these primitives use 100k — they describe the older wire format. Do not change
the parameters here without a coordinated migration across the web client and the
CLI: a changed iteration count silently produces a different key, and every blob
encrypted under the old one stops opening.

## Handling recovered key material

A decrypted secret is plaintext key material with no further protection. Do not
log it, do not write it anywhere durable, and prefer keeping it in a variable
whose lifetime you control over passing it through a framework's state.
