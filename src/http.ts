/**
 * Thin fetch-based transport. Builds URLs and query strings, applies the
 * configured authenticator (which may make an x402 payment), enforces a
 * timeout, surfaces the x402 receipt header, and converts non-2xx responses
 * into typed errors.
 */

import type { Authenticator } from "./auth/index.js";
import { DEFAULT_USER_AGENT, HEADERS } from "./config.js";
import { TtcError, TtcTimeoutError, createApiError } from "./errors.js";

/** Minimal fetch signature the SDK depends on. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Per-request options. */
export interface RequestOptions {
  /**
   * Query parameters; `undefined`/`null` values are skipped. Typed as `object`
   * so the strongly-typed param interfaces from `types.ts` are accepted
   * (TypeScript interfaces lack the implicit index signature `Record` wants).
   */
  query?: object;
  /** JSON request body. */
  body?: unknown;
  /** Caller-supplied abort signal, combined with the timeout. */
  signal?: AbortSignal;
  /**
   * Skip the authenticator for this request. Used by the public `/api/auth/*`
   * endpoints, which must NOT attach a session token or trigger an x402 payment.
   */
  skipAuth?: boolean;
}

/** Constructor options for {@link HttpClient}. */
export interface HttpClientOptions {
  baseUrl: string;
  fetch: FetchLike;
  authenticator: Authenticator;
  timeout: number;
  userAgent?: string;
  defaultHeaders?: Record<string, string>;
  /** Called with the `x-x402-receipt` header value after each response. */
  onReceipt?: (receipt: string | null) => void;
}

export class HttpClient {
  /**
   * The fetch implementation, held as a plain function value.
   *
   * Deliberately NOT called as `this.options.fetch(...)`: a method call sets
   * `this` to the receiver, so that form invokes the browser's native `fetch`
   * with `this === options`. `fetch` is brand-checked in browsers and throws
   * `TypeError: Illegal invocation`; Node's undici is not, so the bug is
   * invisible on the server and fatal in the client. Integrators were working
   * around it by passing `fetch: (i, n) => globalThis.fetch(i, n)`.
   */
  private readonly doFetch: FetchLike;

  constructor(private readonly options: HttpClientOptions) {
    this.doFetch = options.fetch;
  }

  async request<T>(method: string, endpoint: string, opts: RequestOptions = {}): Promise<T> {
    const url = new URL(endpoint, this.options.baseUrl);
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query as Record<string, unknown>)) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.options.userAgent ?? DEFAULT_USER_AGENT,
      ...this.options.defaultHeaders,
    };
    const hasBody = opts.body !== undefined;
    if (hasBody) headers["Content-Type"] = "application/json";

    // Apply auth last so it can override defaults (and run the x402 payment).
    // Skipped for public endpoints (e.g. /api/auth/register, /api/auth/login).
    if (!opts.skipAuth) await this.options.authenticator.apply({ endpoint, method, headers });

    // Timeout via AbortController, linked to any caller-supplied signal.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeout);
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    let response: Response;
    try {
      response = await (0, this.doFetch)(url.toString(), {
        method,
        headers,
        body: hasBody ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      });
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new TtcTimeoutError(`Request to ${endpoint} timed out after ${this.options.timeout}ms`, { cause });
      }
      throw new TtcError(`Network request to ${endpoint} failed: ${(cause as Error).message}`, { cause });
    } finally {
      clearTimeout(timer);
    }

    this.options.onReceipt?.(response.headers.get(HEADERS.receipt));

    const text = await response.text();
    let parsed: unknown;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text; // Non-JSON body (rare); preserve as raw text.
      }
    }

    if (!response.ok) throw createApiError(response.status, parsed);
    return parsed as T;
  }
}
