/**
 * Error hierarchy for the SDK.
 *
 * Every error thrown by the client extends {@link TtcError}, so a single
 * `catch (e) { if (e instanceof TtcError) ... }` covers the whole surface.
 * Errors originating from the API extend {@link TtcApiError} and carry the
 * HTTP `status`, the API `code` (when present), and the raw response `body`.
 */

/** Base class for everything thrown by the SDK. */
export class TtcError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "TtcError";
    // Preserve the original error when one is available (Node 16.9+ / modern browsers).
    if (options?.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

/** Thrown for invalid client configuration (bad keypair, missing fetch, etc.). */
export class TtcConfigError extends TtcError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TtcConfigError";
  }
}

/** Thrown when building or sending the on-chain x402 payment fails. */
export class TtcPaymentError extends TtcError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TtcPaymentError";
  }
}

/** Thrown when a request exceeds the configured timeout. */
export class TtcTimeoutError extends TtcError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "TtcTimeoutError";
  }
}

/** Pull the first usable string out of a possibly-nested error envelope. */
function extractDetail(body: unknown, depth = 0): string | undefined {
  if (typeof body === "string") return body.length > 0 ? body : undefined;
  // Bound the walk: the envelope nests at most a couple of levels, and an
  // adversarial or cyclic payload should not be able to spin here.
  if (depth > 3 || body === null || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  for (const key of ["error", "message", "msg", "detail"]) {
    const found = extractDetail(record[key], depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Base class for non-2xx responses from the API. */
export class TtcApiError extends TtcError {
  /** HTTP status code. */
  readonly status: number;
  /** Application-level error code from the response body, if any. */
  readonly code?: number;
  /** Parsed response body (or raw text when it was not JSON). */
  readonly body: unknown;

  constructor(message: string, status: number, code: number | undefined, body: unknown) {
    super(message);
    this.name = "TtcApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }

  /**
   * The most specific human-readable message in the response, if there is one.
   *
   * The exchange dispatcher wraps a venue's own complaint under `error.error`,
   * and that inner string is the part a user can act on ("API-key format
   * invalid") — the outer one is usually a generic "Exchange request failed".
   * Every integrator was reimplementing this dig; `tetrac-mvp` shipped it as
   * `errorMessage()`.
   *
   * Falls back to `undefined` rather than to {@link Error.message} so callers can
   * tell "the API explained itself" from "it did not", e.g.
   * `err.detail ?? err.message`.
   */
  get detail(): string | undefined {
    return extractDetail(this.body);
  }
}

/** 401 — session token / public key missing or invalid. */
export class TtcAuthError extends TtcApiError {
  constructor(message: string, status: number, code: number | undefined, body: unknown) {
    super(message, status, code, body);
    this.name = "TtcAuthError";
  }
}

/**
 * 402 — payment required. Raised when neither a valid session nor an accepted
 * x402 payment was supplied (or when a supplied payment was rejected).
 */
export class TtcPaymentRequiredError extends TtcApiError {
  constructor(message: string, status: number, code: number | undefined, body: unknown) {
    super(message, status, code, body);
    this.name = "TtcPaymentRequiredError";
  }
}

/** 429 — rate limited. */
export class TtcRateLimitError extends TtcApiError {
  constructor(message: string, status: number, code: number | undefined, body: unknown) {
    super(message, status, code, body);
    this.name = "TtcRateLimitError";
  }
}

/**
 * Build the most specific {@link TtcApiError} subclass for a status code.
 * @internal
 */
export function createApiError(status: number, body: unknown): TtcApiError {
  const record = (body && typeof body === "object" ? (body as Record<string, unknown>) : undefined);
  const message =
    (typeof record?.error === "string" && record.error) ||
    (typeof record?.message === "string" && record.message) ||
    `TetracAPI request failed with status ${status}`;
  const code = typeof record?.code === "number" ? record.code : undefined;

  switch (status) {
    case 401:
      return new TtcAuthError(message, status, code, body);
    case 402:
      return new TtcPaymentRequiredError(message, status, code, body);
    case 429:
      return new TtcRateLimitError(message, status, code, body);
    default:
      return new TtcApiError(message, status, code, body);
  }
}
