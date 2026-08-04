/**
 * `@tetrac/sdk/node` — helpers for local agents, CLIs, and servers.
 *
 * Everything that reads ambient process state lives here rather than in the core
 * entry. The core is isomorphic and must stay that way: `process` does not exist
 * in a browser, and under a bundler `process.env.FOO` is *statically replaced at
 * build time*, so an ambient read from shared code is either undefined or
 * silently frozen to whatever the build saw.
 *
 * ```ts
 * import { TtcClient } from "@tetrac/sdk";
 * import { EnvCredentials, resolveBaseUrlFromEnv } from "@tetrac/sdk/node";
 *
 * const ttc = new TtcClient({
 *   authToken: process.env.TTC_TOKEN!,
 *   publicKey: process.env.TTC_PUBKEY!,
 *   baseUrl: resolveBaseUrlFromEnv(),
 *   credentials: new EnvCredentials(),
 * });
 * ```
 *
 * @packageDocumentation
 */

import type { CredentialProvider } from "../credentials/index.js";
import { DEFAULT_BASE_URL } from "../config.js";
import type { ExchangeCredentials, ExchangeName } from "../types.js";

/** The environment shape this module reads. Injectable so it can be tested. */
export type EnvLike = Record<string, string | undefined>;

function processEnv(): EnvLike {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/**
 * API origin from `TTC_BASE_URL`, falling back to production.
 *
 * Handy for pointing an agent at a local server (`http://localhost:3000`).
 * Trailing slashes are stripped so joining paths never doubles up.
 */
export function resolveBaseUrlFromEnv(env: EnvLike = processEnv()): string {
  const fromEnv = env.TTC_BASE_URL?.trim().replace(/\/+$/, "");
  return fromEnv ? fromEnv : DEFAULT_BASE_URL;
}

/** Uppercase a venue id into the env-var prefix it uses: `hyperliquid` → `HYPERLIQUID`. */
function envPrefix(exchange: ExchangeName): string {
  return exchange.toUpperCase().replace(/[^A-Z0-9]/g, "_");
}

/**
 * Exchange credentials from environment variables.
 *
 * Reads `{VENUE}_API_KEY`, `{VENUE}_API_SECRET`, and optionally
 * `{VENUE}_API_PASSPHRASE`, matching the layout in `.env.sample`:
 *
 * ```
 * BINANCE_API_KEY=…
 * BINANCE_API_SECRET=…
 * OKX_API_PASSPHRASE=…      # only venues that use a third slot
 * ```
 *
 * A blank passphrase is treated as absent rather than sent as `""` — several
 * venue adapters reject an empty third slot outright.
 *
 * The environment is read on every `get` rather than snapshotted at
 * construction, so a long-running agent picks up a rotated key without a
 * restart.
 *
 * **Node only.** In a browser there is no `.env`; bundler-inlined
 * `NEXT_PUBLIC_*` values would ship the user's keys to every visitor. Use
 * `MemoryCredentials` or `EncryptedVault` there.
 */
export class EnvCredentials implements CredentialProvider {
  constructor(private readonly env: EnvLike = processEnv()) {}

  get(exchange: ExchangeName): Promise<ExchangeCredentials | null> {
    const prefix = envPrefix(exchange);
    const apiKey = this.env[`${prefix}_API_KEY`]?.trim();
    const apiSecret = this.env[`${prefix}_API_SECRET`]?.trim();
    if (!apiKey || !apiSecret) return Promise.resolve(null);

    const passphrase = this.env[`${prefix}_API_PASSPHRASE`]?.trim();
    return Promise.resolve({ apiKey, apiSecret, ...(passphrase ? { passphrase } : {}) });
  }

  /** Venues that currently have both a key and a secret set. */
  list(): string[] {
    const venues = new Set<string>();
    for (const name of Object.keys(this.env)) {
      const match = /^(.+)_API_KEY$/.exec(name);
      if (match && this.env[name]?.trim() && this.env[`${match[1]}_API_SECRET`]?.trim()) {
        venues.add(match[1]!.toLowerCase());
      }
    }
    return [...venues].sort();
  }
}
