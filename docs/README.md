<div align="center">

# 📚 `@tetrac/sdk` documentation

[← Back to the README](../README.md) ·
[npm](https://www.npmjs.com/package/@tetrac/sdk) ·
[Examples](../examples/) ·
[Changelog](../CHANGELOG.md)

</div>

---

The [top-level README](../README.md) is the integration guide — install,
authenticate, make a call. These pages are the detail behind it.

| Page | Covers |
| --- | --- |
| [authentication.md](./authentication.md) | Session tokens, x402 micropayments, where accounts come from |
| [credentials.md](./credentials.md) | Exchange API keys — providers, browser storage, writing your own |
| [api-reference.md](./api-reference.md) | Every resource and method, typed reads, raw dispatch |
| [configuration.md](./configuration.md) | Client and signer options, environment variables |
| [errors.md](./errors.md) | The error hierarchy, and which message to show a user |
| [architecture.md](./architecture.md) | Subpaths, bundle budget, the import boundaries that keep it isomorphic |
| [crypto.md](./crypto.md) | `@tetrac/sdk/crypto` — key derivation and wallet-blob decryption |
| [migration-0.1-to-0.2.md](./migration-0.1-to-0.2.md) | Upgrading from 0.1.x |
| [development.md](./development.md) | Building, testing, and publishing this package |

Runnable code lives in [`examples/`](../examples/), typechecked in CI against
`src/`.

## Where to start

- **Reading market data** → [authentication.md](./authentication.md#session-auth-registered-tetracusers)
  then [api-reference.md](./api-reference.md#ttcmarkets--market-data)
- **Trading through a venue** → [credentials.md](./credentials.md) then
  [api-reference.md](./api-reference.md#ttcexchanges--exchange-infrastructure)
- **Shipping this in a browser** → [credentials.md](./credentials.md#browser-key-storage--read-this-before-shipping)
  and [architecture.md](./architecture.md)
- **Paying per call instead of holding an account** →
  [authentication.md](./authentication.md#x402-micropayment-auth-pay-per-call)
