/**
 * `@tetrac/sdk/credentials` — where exchange API keys come from.
 *
 * `0.1.x` took `apiKey` / `apiSecret` / `passphrase` inline on every call, which
 * pushed storage, encryption, and lifetime onto each integrator. That is a fine
 * default for a script reading `.env`, and a bad one for a browser app holding
 * an end user's keys — the reference integration had to invent its own encrypted
 * vault, and the next integrator would have invented a worse one.
 *
 * A provider decouples *where keys live* from *how you trade*. The same calling
 * code runs in a local agent and in a browser; only the constructor differs:
 *
 * ```ts
 * // local agent — keys from the environment
 * import { EnvCredentials } from "@tetrac/sdk/node";
 * const ttc = new TtcClient({ authToken, publicKey, credentials: new EnvCredentials() });
 *
 * // browser — keys encrypted at rest on the user's device
 * import { EncryptedVault } from "@tetrac/sdk/browser";
 * const ttc = new TtcClient({ authToken, publicKey, credentials: new EncryptedVault() });
 *
 * // identical from here on
 * await ttc.exchanges.read({ method: "getPositions", exchange: "hyperliquid" });
 * ```
 *
 * Inline credentials still work and still win when both are present, so nothing
 * in `0.1.x` breaks.
 *
 * @packageDocumentation
 */

import type { ExchangeCredentials, ExchangeName } from "../types.js";

export type { ExchangeCredentials } from "../types.js";

/**
 * Resolves exchange API credentials on demand.
 *
 * `get` is async so an implementation can decrypt, prompt, or hit a keychain at
 * call time rather than holding plaintext for the life of the process. Return
 * `null` — do not throw — when nothing is stored for a venue; the caller turns
 * that into a clear configuration error naming the venue.
 */
export interface CredentialProvider {
  /** Credentials for a venue, or `null` if none are held. */
  get(exchange: ExchangeName): Promise<ExchangeCredentials | null>;
  /**
   * Optional hook called once the request that used these credentials has
   * finished, so an implementation can drop plaintext it was caching.
   *
   * Best-effort by nature: JavaScript strings are immutable and garbage
   * collected, so this cannot scrub key material from memory the way
   * `explicit_bzero` would. It shortens the window; it does not close it.
   */
  release?(exchange: ExchangeName): void;
}

/** True when the object has at least the key and secret filled in. */
export function hasCredentials(value: ExchangeCredentials | null | undefined): boolean {
  return Boolean(value?.apiKey && value?.apiSecret);
}

/**
 * A fixed, read-only set of credentials keyed by venue.
 *
 * For tests, scripts, and any caller that already holds the keys and does not
 * need storage. The map is copied on construction, so later mutation of the
 * caller's object does not change what the provider returns.
 */
export function staticCredentials(
  entries: Partial<Record<ExchangeName, ExchangeCredentials>>,
): CredentialProvider {
  const frozen = new Map<string, ExchangeCredentials>(
    Object.entries(entries).filter((e): e is [string, ExchangeCredentials] => Boolean(e[1])),
  );
  return {
    get: (exchange) => Promise.resolve(frozen.get(exchange) ?? null),
  };
}

/**
 * Credentials held in memory for the lifetime of the process or browser tab.
 *
 * The safest browser option and the right default for a high-value account:
 * nothing is written to disk, so a stolen profile directory, a backup, or an
 * extension reading `localStorage` yields nothing. The cost is that the user
 * re-enters keys after every reload. {@link EncryptedVault} in
 * `@tetrac/sdk/browser` trades that for at-rest persistence.
 */
export class MemoryCredentials implements CredentialProvider {
  private readonly store = new Map<string, ExchangeCredentials>();

  constructor(initial?: Partial<Record<ExchangeName, ExchangeCredentials>>) {
    for (const [exchange, credentials] of Object.entries(initial ?? {})) {
      if (credentials) this.store.set(exchange, credentials);
    }
  }

  get(exchange: ExchangeName): Promise<ExchangeCredentials | null> {
    return Promise.resolve(this.store.get(exchange) ?? null);
  }

  /** Add or replace one venue's credentials. */
  set(exchange: ExchangeName, credentials: ExchangeCredentials): this {
    this.store.set(exchange, credentials);
    return this;
  }

  /** Forget one venue. Returns whether anything was stored. */
  delete(exchange: ExchangeName): boolean {
    return this.store.delete(exchange);
  }

  /** Venues with credentials held. */
  list(): ExchangeName[] {
    return [...this.store.keys()];
  }

  /** Forget everything. */
  clear(): void {
    this.store.clear();
  }
}
