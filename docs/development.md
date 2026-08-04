# Development

```bash
npm install
npm run typecheck   # tsc --noEmit, plus the examples
npm test            # vitest — node + jsdom projects, offline (x402 is stubbed)
npm run build       # tsup (js) + tsc (types) → dist/
```

Before publishing, these should all be clean:

```bash
npx @arethetypeswrong/cli --pack .   # ESM/CJS type resolution, all subpaths
npx publint                          # packaging correctness
npm audit --omit=dev                 # what consumers actually install
```

`npm run check` runs the whole sequence — typecheck, tests, build, bundle-size
budget, type resolution, packaging, audit.

## Two notes for anyone touching the build

- **Declarations come from `tsc`, not tsup.** TypeScript 7 is the native Go port
  and ships no JS compiler API, so tsup's `dts` step (`rollup-plugin-dts`)
  crashes on load. `scripts/build-types.mjs` emits two trees — `dist/` for ESM and
  `dist/cjs/` with its own `{"type":"commonjs"}` marker — which is what keeps
  `require()` from resolving ESM-flavoured types.
- **`test/import-boundary.test.ts` is a guardrail, not a unit test.** It walks the
  static import graph per entry and fails if the core gains a Node built-in, a
  `@solana/*` import, or a runtime-specific global. If it fails, the fix is
  almost never to change the test.

## Examples are typechecked

[`examples/tsconfig.json`](../examples/tsconfig.json) points the package
specifiers at `src/`, so an example that drifts from the API fails
`npm run typecheck` in the commit that breaks it rather than after publish. The
root config excludes `examples/`, which is exactly how `x402-payment.ts` once
kept compiling against an `x402: { keypair }` option that no longer existed.

Add new examples to that directory and to the table in the
[README](../README.md#-examples); nothing else is needed to get them checked.

## Version constant

`src/version.ts` is generated from `package.json` by `scripts/sync-version.mjs`,
which runs on `prebuild`. After bumping the version, run `npm run sync:version`
(or any build) — `test/version.test.ts` fails if the two drift.
