# Errors

Every error extends `TtcError`. API responses map to specific subclasses:

```ts
import { TtcApiError, TtcAuthError, TtcPaymentRequiredError, TtcRateLimitError } from "@tetrac/sdk";

try {
  await ttc.markets.openInterest();
} catch (e) {
  if (e instanceof TtcPaymentRequiredError) {
    // 402 — no valid session / x402 payment was rejected
  } else if (e instanceof TtcAuthError) {
    // 401
  } else if (e instanceof TtcRateLimitError) {
    // 429
  } else if (e instanceof TtcApiError) {
    console.error(e.status, e.code, e.body);
  }
}
```

| Class | When |
| --- | --- |
| `TtcConfigError` | Bad client config (missing keypair, no `fetch`, no credentials for a venue) |
| `TtcPaymentError` | The on-chain x402 payment failed to send/confirm |
| `TtcTimeoutError` | Request exceeded the configured `timeout` |
| `TtcAuthError` | HTTP 401 |
| `TtcPaymentRequiredError` | HTTP 402 |
| `TtcRateLimitError` | HTTP 429 |
| `TtcApiError` | Any other non-2xx (carries `status`, `code`, `body`, `detail`) |

Note the two payment errors are different failures: `TtcPaymentError` means your
transaction never made it on chain, `TtcPaymentRequiredError` means the server
did not accept what you sent.

## `TtcApiError.detail` — the message worth showing a user

The exchange dispatcher nests a venue's own complaint under `error.error`, while
the outer message stays generic. The inner string is the actionable one:

```ts
catch (e) {
  if (e instanceof TtcApiError) {
    // "API-key format invalid" rather than "Exchange request failed"
    setError(e.detail ?? e.message);
  }
}
```

`detail` walks `error → message → msg → detail` to a bounded depth and returns
`undefined` when the API explained nothing — so `detail ?? message` lets you tell
the two cases apart.
