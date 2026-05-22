import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  // Dual output so both `import` (ESM) and `require` (CJS) consumers work.
  format: ["esm", "cjs"],
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
  dts: true,
  sourcemap: true,
  clean: true,
  treeshake: true,
  target: "node18",
  // Keep the heavy Solana packages out of the bundle; they are runtime deps.
  external: ["@solana/web3.js", "@solana/spl-token"],
});
