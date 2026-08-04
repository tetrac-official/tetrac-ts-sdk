/**
 * `@tetrac/sdk/browser` — client-side credential storage.
 *
 * For apps where the exchange API keys belong to the **end user** and must not
 * reach the integrator's server. Keys go from the user's device straight to the
 * Tetrac API; at rest they are AES-GCM ciphertext in `localStorage`, encrypted
 * under a **non-extractable** `CryptoKey` held in IndexedDB.
 *
 * ## What this protects against
 *
 * Anything that can read storage but cannot execute script on the origin: a
 * stolen profile directory, a filesystem backup, an extension reading
 * `localStorage`, a pasted devtools dump. All of those get ciphertext plus a key
 * handle that `exportKey` refuses to unwrap — the raw bytes cannot be read back
 * out of IndexedDB by anything, including this code.
 *
 * ## What it does NOT protect against
 *
 * Script execution on your origin. XSS can call {@link EncryptedVault.get} exactly
 * as the app does. **No browser primitive fixes this**, and any library claiming
 * otherwise is selling you something. The real mitigations are venue-side, and
 * belong in your UI at the point of key entry:
 *
 *   - create **trade-only** API keys with withdrawals disabled;
 *   - add an IP allowlist where the venue supports one;
 *   - for high-value accounts prefer `MemoryCredentials`, which never persists.
 *
 * Say this to your users. Do not describe this as "secure storage".
 *
 * @packageDocumentation
 */

import type { CredentialProvider } from "../credentials/index.js";
import { TtcConfigError } from "../errors.js";
import type { ExchangeCredentials, ExchangeName } from "../types.js";

/** A stored venue entry: the credentials plus when they were saved. */
export interface VaultEntry {
  exchange: ExchangeName;
  credentials: ExchangeCredentials;
  /** Epoch ms the entry was written. */
  savedAt: number;
  /** Result of the last connection probe the app ran, if it ran one. */
  lastCheck?: { ok: boolean; at: number; message?: string };
}

/** Tuning knobs. The defaults are right for a single-app origin. */
export interface EncryptedVaultOptions {
  /** `localStorage` key holding the ciphertext. Change it to run two vaults on one origin. */
  storageKey?: string;
  /** IndexedDB database name. */
  databaseName?: string;
  /** Storage backend. Defaults to `localStorage`; pass `sessionStorage` for tab-scoped keys. */
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
}

const DEFAULTS = {
  storageKey: "tetrac.vault.v1",
  databaseName: "tetrac-sdk",
  objectStore: "keys",
  keyName: "vault-aes-key",
} as const;

/** 96 bits — the size AES-GCM is specified and optimised for. */
const IV_BYTES = 12;

function requireBrowser(): void {
  if (typeof indexedDB === "undefined" || typeof globalThis.crypto?.subtle === "undefined") {
    throw new TtcConfigError(
      "EncryptedVault requires a browser with IndexedDB and Web Crypto. On a server use " +
        "`EnvCredentials` from @tetrac/sdk/node, or `MemoryCredentials` from @tetrac/sdk/credentials.",
    );
  }
}

// ── IndexedDB: home of the non-extractable AES key ───────────────────────────

function openDb(databaseName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    // Runs only on first open (or a version bump) — create the object store.
    request.onupgradeneeded = () => request.result.createObjectStore(DEFAULTS.objectStore);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open the credential vault"));
  });
}

function idbGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(DEFAULTS.objectStore, "readonly").objectStore(DEFAULTS.objectStore).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error("Vault read failed"));
  });
}

function idbPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEFAULTS.objectStore, "readwrite");
    tx.objectStore(DEFAULTS.objectStore).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Vault write failed"));
  });
}

// ── base64 for a Uint8Array, without pulling in a dependency ─────────────────

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// Returns `Uint8Array<ArrayBuffer>` explicitly: the default inference is
// `ArrayBufferLike`, which includes `SharedArrayBuffer` and so is not assignable
// to the `BufferSource` WebCrypto wants.
function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * Exchange credentials, encrypted at rest on the user's own device.
 *
 * Read the module docs above before shipping this — particularly the part about
 * what it does not defend against.
 */
export class EncryptedVault implements CredentialProvider {
  private readonly storageKey: string;
  private readonly databaseName: string;
  private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  private keyPromise?: Promise<CryptoKey>;

  constructor(options: EncryptedVaultOptions = {}) {
    requireBrowser();
    this.storageKey = options.storageKey ?? DEFAULTS.storageKey;
    this.databaseName = options.databaseName ?? DEFAULTS.databaseName;
    this.storage = options.storage ?? localStorage;
  }

  /**
   * Fetch the vault key, generating it on first use.
   *
   * `extractable: false` means what IndexedDB structured-clones is a *handle*,
   * not key material: `crypto.subtle.exportKey` on it rejects, so the raw bytes
   * cannot be recovered from the database by any code on this origin.
   *
   * The promise is memoised, not the key — concurrent first calls would
   * otherwise race and generate two keys, and the loser's ciphertext would be
   * permanently unreadable.
   */
  private vaultKey(): Promise<CryptoKey> {
    this.keyPromise ??= (async () => {
      const db = await openDb(this.databaseName);
      const existing = await idbGet<CryptoKey>(db, DEFAULTS.keyName);
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ]);
      await idbPut(db, DEFAULTS.keyName, key);
      return key;
    })();
    return this.keyPromise;
  }

  private async encrypt(plaintext: string): Promise<string> {
    const key = await this.vaultKey();
    // A fresh IV per write. GCM is catastrophically broken by IV reuse: two
    // messages under the same key and IV leak their XOR and the auth key.
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext)),
    );
    // Prefix the IV so one opaque string round-trips through storage.
    const joined = new Uint8Array(iv.length + ciphertext.length);
    joined.set(iv);
    joined.set(ciphertext, iv.length);
    return toBase64(joined);
  }

  private async decrypt(payload: string): Promise<string> {
    const key = await this.vaultKey();
    const raw = fromBase64(payload);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: raw.subarray(0, IV_BYTES) },
      key,
      raw.subarray(IV_BYTES),
    );
    return new TextDecoder().decode(plaintext);
  }

  /**
   * Every stored venue, keyed by exchange id.
   *
   * Decrypts on each call and keeps no plaintext field, so credentials live only
   * as long as the caller holds them — which is what makes {@link release} a
   * no-op rather than a lie.
   */
  async load(): Promise<Record<string, VaultEntry>> {
    const blob = this.storage.getItem(this.storageKey);
    if (!blob) return {};
    try {
      return JSON.parse(await this.decrypt(blob)) as Record<string, VaultEntry>;
    } catch {
      // Ciphertext we can no longer read: the IndexedDB key was cleared while
      // storage survived, or vice versa. Drop it rather than wedging the app on
      // a decrypt error the user has no way to resolve — they must re-enter keys
      // either way, and a permanently throwing vault is worse than an empty one.
      this.storage.removeItem(this.storageKey);
      return {};
    }
  }

  private async save(vault: Record<string, VaultEntry>): Promise<void> {
    this.storage.setItem(this.storageKey, await this.encrypt(JSON.stringify(vault)));
  }

  /** CredentialProvider: resolve one venue's credentials, or `null`. */
  async get(exchange: ExchangeName): Promise<ExchangeCredentials | null> {
    return (await this.load())[exchange]?.credentials ?? null;
  }

  /**
   * No-op, deliberately.
   *
   * Nothing is cached between calls — {@link get} decrypts fresh each time — so
   * there is nothing to drop. Present so the vault satisfies the full
   * `CredentialProvider` shape and stays swappable with a caching implementation.
   */
  release(): void {
    /* nothing retained */
  }

  /** Add or replace one venue. Returns the updated vault. */
  async put(entry: VaultEntry): Promise<Record<string, VaultEntry>> {
    const vault = await this.load();
    vault[entry.exchange] = entry;
    await this.save(vault);
    return vault;
  }

  /** Forget one venue. Returns the updated vault. */
  async remove(exchange: ExchangeName): Promise<Record<string, VaultEntry>> {
    const vault = await this.load();
    delete vault[exchange];
    await this.save(vault);
    return vault;
  }

  /** Venues with credentials stored. */
  async list(): Promise<ExchangeName[]> {
    return Object.keys(await this.load());
  }

  /**
   * Delete all stored credentials.
   *
   * Removes the ciphertext only; the AES key stays in IndexedDB and is reused.
   * That is intentional — dropping the key would strand any ciphertext written
   * by another vault instance on the same origin.
   */
  clear(): void {
    this.storage.removeItem(this.storageKey);
  }
}
