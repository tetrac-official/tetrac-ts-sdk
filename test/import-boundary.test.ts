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
    expect(files).toContain("auth/x402.ts");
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

  it("does not reach the Node-only account crypto", () => {
    const crypto = [...graph.keys()].filter((f) => f.includes(`${SRC}/crypto/`));
    expect(crypto).toEqual([]);
  });
});

describe("import boundary: `./crypto` is the Node-only subpath", () => {
  it("is where `node:crypto` lives", () => {
    const graph = reachableFrom(join(SRC, "crypto", "index.ts"));
    const specs = [...graph.values()].flatMap(specifiersOf);
    expect(specs).toContain("node:crypto");
  });
});
