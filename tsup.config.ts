import { defineConfig } from "tsup";

export default defineConfig({
  // Two entries, two public specifiers: the isomorphic core (`@tetrac/sdk`) and
  // the Node-only account crypto (`@tetrac/sdk/crypto`). Keeping them separate
  // is what keeps `node:crypto` out of the core's import graph — see
  // `src/crypto/index.ts`.
  entry: [
    "src/index.ts",
    "src/crypto/index.ts",
    "src/x402/index.ts",
    "src/credentials/index.ts",
    "src/node/index.ts",
    "src/browser/index.ts",
  ],
  // Dual output so both `import` (ESM) and `require` (CJS) consumers work.
  format: ["esm", "cjs"],
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
  // Declarations are emitted by `tsc --emitDeclarationOnly` (see the `build`
  // script), NOT by tsup. tsup's dts step uses rollup-plugin-dts, which loads
  // the TypeScript *JS compiler API* — and TypeScript 7 (the native Go port)
  // no longer ships one, so `dts: true` crashes at plugin load.
  dts: false,
  sourcemap: true,
  clean: true,
  treeshake: true,
  target: "node18",
  // Keep the heavy Solana packages out of the bundle; they are runtime deps.
  external: ["@solana/web3.js", "@solana/spl-token"],
});
