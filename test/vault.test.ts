// @vitest-environment jsdom

/**
 * `EncryptedVault` — browser credential storage.
 *
 * Runs under jsdom with `fake-indexeddb`, which is enough to exercise the real
 * thing: WebCrypto comes from Node, and a non-extractable `CryptoKey` survives
 * fake-indexeddb's structured clone and still encrypts and decrypts (verified
 * before this suite was written).
 *
 * The properties worth asserting are the security ones — that plaintext never
 * reaches storage, that the key cannot be exported, that IVs never repeat — plus
 * the recovery path for the half-cleared state that users actually hit.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { EncryptedVault } from "../src/browser/index.js";
import { TtcClient, type FetchLike } from "../src/index.js";

const CREDS = { apiKey: "key-abc", apiSecret: "secret-xyz", passphrase: "pass-123" };

/** A fresh vault on its own storage key and database, so tests cannot bleed into each other. */
let counter = 0;
function freshVault(storage?: Storage) {
  counter += 1;
  return new EncryptedVault({
    storageKey: `test.vault.${counter}`,
    databaseName: `test-db-${counter}`,
    ...(storage ? { storage } : {}),
  });
}

beforeEach(() => localStorage.clear());

describe("EncryptedVault round-trip", () => {
  it("stores, reads back, lists, and removes", async () => {
    const vault = freshVault();
    expect(await vault.list()).toEqual([]);
    expect(await vault.get("binance")).toBeNull();

    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1_700_000_000_000 });
    expect(await vault.get("binance")).toEqual(CREDS);
    expect(await vault.list()).toEqual(["binance"]);

    await vault.remove("binance");
    expect(await vault.get("binance")).toBeNull();
    expect(await vault.list()).toEqual([]);
  });

  it("keeps several venues independently", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });
    await vault.put({ exchange: "okx", credentials: { apiKey: "k2", apiSecret: "s2" }, savedAt: 2 });

    expect((await vault.list()).sort()).toEqual(["binance", "okx"]);
    expect(await vault.get("okx")).toEqual({ apiKey: "k2", apiSecret: "s2" });
    // Removing one leaves the other intact.
    await vault.remove("binance");
    expect(await vault.get("okx")).toEqual({ apiKey: "k2", apiSecret: "s2" });
  });

  it("preserves the lastCheck metadata the UI renders", async () => {
    const vault = freshVault();
    const lastCheck = { ok: true, at: 1_700_000_000_000 };
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1, lastCheck });
    expect((await vault.load()).binance?.lastCheck).toEqual(lastCheck);
  });
});

describe("EncryptedVault at rest", () => {
  it("writes ciphertext — no secret appears in storage", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });

    const stored = localStorage.getItem(`test.vault.${counter}`)!;
    expect(stored).toBeTruthy();
    // The whole point: none of the plaintext, nor the venue id, is readable.
    for (const secret of [CREDS.apiKey, CREDS.apiSecret, CREDS.passphrase, "binance"]) {
      expect(stored).not.toContain(secret);
    }
    // ...and it is not merely base64-encoded JSON either.
    expect(atob(stored)).not.toContain("apiKey");
  });

  it("uses a fresh IV per write (GCM is broken by IV reuse)", async () => {
    const vault = freshVault();
    const ivs = new Set<string>();
    for (let i = 0; i < 12; i++) {
      await vault.put({ exchange: "binance", credentials: CREDS, savedAt: i });
      const raw = atob(localStorage.getItem(`test.vault.${counter}`)!);
      ivs.add(raw.slice(0, 12));
    }
    expect(ivs.size).toBe(12);
  });

  it("holds a non-extractable key — the raw bytes cannot be read back", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });

    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open(`test-db-${counter}`, 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const key: CryptoKey = await new Promise((resolve, reject) => {
      const request = db.transaction("keys", "readonly").objectStore("keys").get("vault-aes-key");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
  });

  it("reuses one key across instances, so a reload still decrypts", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });

    // Same storage key + database = the returning-user case after a page reload.
    const reopened = new EncryptedVault({
      storageKey: `test.vault.${counter}`,
      databaseName: `test-db-${counter}`,
    });
    expect(await reopened.get("binance")).toEqual(CREDS);
  });

  it("does not race two keys when first use is concurrent", async () => {
    // Both writes hit `vaultKey()` before either resolves. If the promise were
    // not memoised, two keys would be generated and the loser's ciphertext would
    // be permanently unreadable.
    const vault = freshVault();
    await Promise.all([
      vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 }),
      vault.put({ exchange: "okx", credentials: { apiKey: "k2", apiSecret: "s2" }, savedAt: 2 }),
    ]);
    // One of the two concurrent read-modify-writes wins; whichever it is must be
    // readable, which is what proves a single key was used.
    expect(await vault.list()).not.toEqual([]);
    await vault.put({ exchange: "kraken", credentials: CREDS, savedAt: 3 });
    expect(await vault.get("kraken")).toEqual(CREDS);
  });
});

describe("EncryptedVault recovery", () => {
  /**
   * The half-cleared state real users reach: "Clear site data" wipes IndexedDB
   * while a `localStorage` backup survives, or vice versa. The vault must reset
   * to empty rather than throw forever — the user has to re-enter keys either
   * way, and a permanently throwing vault is strictly worse than an empty one.
   */
  it("drops unreadable ciphertext instead of wedging", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });
    const storageKey = `test.vault.${counter}`;

    // Ciphertext that will not authenticate under this vault's key.
    localStorage.setItem(storageKey, btoa(String.fromCharCode(...new Uint8Array(40))));

    expect(await vault.load()).toEqual({});
    expect(localStorage.getItem(storageKey)).toBeNull(); // and it cleaned up after itself
  });

  it("treats malformed base64 as empty, not as a crash", async () => {
    const vault = freshVault();
    localStorage.setItem(`test.vault.${counter}`, "!!!not base64!!!");
    expect(await vault.load()).toEqual({});
  });

  it("clear() removes ciphertext", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });
    vault.clear();
    expect(await vault.list()).toEqual([]);
  });
});

describe("EncryptedVault as a CredentialProvider", () => {
  it("feeds ttc.exchanges without credentials being passed inline", async () => {
    const vault = freshVault();
    await vault.put({ exchange: "hyperliquid", credentials: CREDS, savedAt: 1 });

    let sent: Record<string, unknown> | undefined;
    const fetchImpl: FetchLike = async (_url, init) => {
      sent = JSON.parse(init!.body as string);
      return new Response(JSON.stringify({ success: true, data: [] }), {
        headers: { "content-type": "application/json" },
      });
    };

    const ttc = new TtcClient({ authToken: "t", publicKey: "p", fetch: fetchImpl, credentials: vault });
    await ttc.exchanges.read({ method: "getPositions", exchange: "hyperliquid" });

    expect(sent).toMatchObject({ exchangeName: "hyperliquid", credentials: CREDS });
  });

  it("supports sessionStorage for tab-scoped credentials", async () => {
    const vault = freshVault(sessionStorage);
    await vault.put({ exchange: "binance", credentials: CREDS, savedAt: 1 });
    expect(await vault.get("binance")).toEqual(CREDS);
    expect(localStorage.getItem(`test.vault.${counter}`)).toBeNull();
    expect(sessionStorage.getItem(`test.vault.${counter}`)).toBeTruthy();
  });
});
