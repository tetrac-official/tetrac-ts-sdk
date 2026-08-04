/**
 * The core entry (`@tetrac/sdk`) must stay free of Node built-ins.
 *
 * This is the invariant that lets a browser bundle `@tetrac/sdk` with no
 * bundler configuration. It was broken for the whole of 0.1.x: `src/index.ts`
 * re-exported the account crypto, which top-level imports `node:crypto`, and
 * the reference integration (`tetrac-mvp`) had to carry a `resolveAlias` plus a
 * hand-written 60-line fake `crypto` module to compile at all.
 *
 * A single re-added import would silently reintroduce that tax on every
 * integrator, so it is asserted rather than documented. Node-only code belongs
 * behind a subpath — today `@tetrac/sdk/crypto`, which is deliberately NOT
 * reachable from here.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src");

/** Every `from "…"` specifier in a source file (static import, re-export, or type-only). */
function specifiersOf(source: string): string[] {
  return [...source.matchAll(/(?:^|\n)\s*(?:import|export)[\s\S]*?from\s*["']([^"']+)["']/g)].map(
    (m) => m[1]!,
  );
}

/** Walk the static import graph from an entry, returning every reachable source file. */
function reachableFrom(entry: string): Map<string, string> {
  const seen = new Map<string, string>();
  const queue = [entry];

  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    const source = readFileSync(file, "utf-8");
    seen.set(file, source);

    for (const spec of specifiersOf(source)) {
      if (!spec.startsWith(".")) continue; // bare specifier — a dependency, not our source
      // TS/NodeNext writes runtime-correct `.js` specifiers; the file on disk is `.ts`.
      queue.push(join(dirname(file), spec.replace(/\.js$/, ".ts")));
    }
  }
  return seen;
}

describe("import boundary: the `.` entry is isomorphic", () => {
  const graph = reachableFrom(join(SRC, "index.ts"));

  it("reaches the resources it is supposed to", () => {
    // Guards the walker itself: a regex that silently matched nothing would make
    // every assertion below vacuously pass.
    const files = [...graph.keys()].map((f) => f.slice(SRC.length + 1));
    expect(files).toContain("client.ts");
    expect(files).toContain("resources/exchanges.ts");
    expect(files).toContain("auth/index.ts");
    expect(files.length).toBeGreaterThan(8);
  });

  it("imports no Node built-in", () => {
    const offenders: string[] = [];
    for (const [file, source] of graph) {
      for (const spec of specifiersOf(source)) {
        // `node:*` prefixed, or a bare builtin name — tsup rewrites `node:crypto`
        // to `crypto` on the way out, and either form breaks a browser bundle.
        if (/^node:/.test(spec) || ["crypto", "fs", "path", "os", "buffer", "stream"].includes(spec))
          offenders.push(`${file.slice(SRC.length + 1)} → ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not reach the account crypto subpath", () => {
    const crypto = [...graph.keys()].filter((f) => f.includes(`${SRC}/crypto/`));
    expect(crypto).toEqual([]);
  });

  /**
   * The core must not import Solana. `@solana/web3.js` + `@solana/spl-token` are
   * 58 KB gzipped across 60 transitive packages and carry every open advisory in
   * this project's tree — and only x402 payers execute a line of them. They are
   * optional peer dependencies reachable solely through `@tetrac/sdk/x402`, so a
   * consumer who never pays never installs them. An import here would make them
   * mandatory again, and `npm install @tetrac/sdk` would start failing outright
   * for anyone who did not install the peers.
   */
  it("does not reach Solana", () => {
    const offenders: string[] = [];
    for (const [file, source] of graph) {
      for (const spec of specifiersOf(source)) {
        if (spec.startsWith("@solana/")) offenders.push(`${file.slice(SRC.length + 1)} → ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not reach the x402 subpath", () => {
    expect([...graph.keys()].filter((f) => f.includes(`${SRC}/x402/`))).toEqual([]);
  });
});

describe("import boundary: `./x402` is where Solana is allowed", () => {
  it("reaches the signer and imports Solana", () => {
    const graph = reachableFrom(join(SRC, "x402", "index.ts"));
    expect([...graph.keys()].map((f) => f.slice(SRC.length + 1))).toContain("x402/signer.ts");
    expect([...graph.values()].flatMap(specifiersOf)).toContain("@solana/web3.js");
  });
});

/**
 * `./crypto` used to be the quarantine for `node:crypto` — this suite asserted
 * the built-in lived *there*. It no longer lives anywhere: the account crypto
 * was migrated to `@noble/*` + `crypto.getRandomValues`, so the subpath is now
 * isomorphic too and exists only to keep rarely-used code out of the core
 * bundle. The invariant tightened accordingly.
 */
describe("import boundary: `./crypto` is isomorphic too", () => {
  const graph = reachableFrom(join(SRC, "crypto", "index.ts"));

  it("reaches the account module", () => {
    // Guards the walker, as above.
    expect([...graph.keys()].map((f) => f.slice(SRC.length + 1))).toContain("crypto/account.ts");
  });

  it("imports no Node built-in", () => {
    const offenders: string[] = [];
    for (const [file, source] of graph) {
      for (const spec of specifiersOf(source)) {
        if (/^node:/.test(spec) || ["crypto", "fs", "path", "os", "buffer", "stream"].includes(spec))
          offenders.push(`${file.slice(SRC.length + 1)} → ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("does not reach Solana — Ed25519 comes from @noble/curves now", () => {
    const specs = [...graph.values()].flatMap(specifiersOf);
    expect(specs.filter((s) => s.startsWith("@solana/"))).toEqual([]);
  });
});

/**
 * Globals, not just imports.
 *
 * `node:crypto` shows up as an import specifier and is caught above, but
 * `process`, `localStorage`, `indexedDB`, and `Buffer` are *globals* — they leave
 * no import to grep for and blow up only at runtime, in whichever runtime lacks
 * them. That is precisely the class of bug that made 0.1.x unusable in a browser,
 * so it is asserted rather than trusted.
 *
 * The rule per entry:
 *   - core + credentials → isomorphic, so neither Node nor browser globals
 *   - browser            → browser globals fine, Node globals not
 *   - node               → `process` is the entire point; browser globals not
 */
describe("runtime globals stay inside their entry", () => {
  const NODE_GLOBALS = /\b(?:process|Buffer|__dirname|__filename)\b/;
  const BROWSER_GLOBALS = /\b(?:localStorage|sessionStorage|indexedDB|window|document|btoa|atob)\b/;

  /** Strip comments and JSDoc so prose about `process` doesn't trip the scan. */
  function code(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  }

  const scan = (entry: string[], pattern: RegExp) => {
    const offenders: string[] = [];
    for (const [file, source] of reachableFrom(join(SRC, ...entry))) {
      const match = pattern.exec(code(source));
      if (match) offenders.push(`${file.slice(SRC.length + 1)} → ${match[0]}`);
    }
    return offenders;
  };

  it("core uses no Node and no browser globals", () => {
    expect(scan(["index.ts"], NODE_GLOBALS)).toEqual([]);
    expect(scan(["index.ts"], BROWSER_GLOBALS)).toEqual([]);
  });

  it("credentials is isomorphic", () => {
    expect(scan(["credentials", "index.ts"], NODE_GLOBALS)).toEqual([]);
    expect(scan(["credentials", "index.ts"], BROWSER_GLOBALS)).toEqual([]);
  });

  it("crypto is isomorphic", () => {
    expect(scan(["crypto", "index.ts"], NODE_GLOBALS)).toEqual([]);
    expect(scan(["crypto", "index.ts"], BROWSER_GLOBALS)).toEqual([]);
  });

  it("browser uses browser globals but no Node ones", () => {
    expect(scan(["browser", "index.ts"], NODE_GLOBALS)).toEqual([]);
    // Guards the scanner: if this were empty the assertion above would be vacuous.
    expect(scan(["browser", "index.ts"], BROWSER_GLOBALS).length).toBeGreaterThan(0);
  });

  it("node uses `process` but no browser globals", () => {
    expect(scan(["node", "index.ts"], BROWSER_GLOBALS)).toEqual([]);
    expect(scan(["node", "index.ts"], NODE_GLOBALS).length).toBeGreaterThan(0);
  });
});
