/**
 * Emit two declaration trees so both module systems resolve correct types.
 *
 * TypeScript decides whether a `.d.ts` describes an ESM or a CJS module from
 * the nearest `package.json` "type" field. This package is `"type": "module"`,
 * so a single tree makes `require("@tetrac/sdk")` resolve ESM declarations for
 * a CommonJS bundle ("Masquerading as ESM"). Emitting a second tree under
 * `dist/cjs/` with its own `{"type":"commonjs"}` marker fixes the `require`
 * condition without changing the runtime output.
 *
 * Declarations come from `tsc` rather than tsup because tsup's dts step loads
 * the TypeScript JS compiler API, which TypeScript 7 (native Go port) drops.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const tsc = join(root, "node_modules", ".bin", "tsc");
const run = (args) => execFileSync(tsc, args, { cwd: root, stdio: "inherit" });

// ESM tree → dist/*.d.ts (the "import" and default condition).
run(["--emitDeclarationOnly"]);

// CJS tree → dist/cjs/*.d.ts (the "require" condition). Maps are redundant here.
run(["--emitDeclarationOnly", "--outDir", "dist/cjs", "--declarationMap", "false"]);

const cjsDir = join(root, "dist", "cjs");
mkdirSync(cjsDir, { recursive: true });
writeFileSync(join(cjsDir, "package.json"), `${JSON.stringify({ type: "commonjs" }, null, 2)}\n`);

console.log("Declarations emitted: dist/ (esm) + dist/cjs/ (cjs)");
