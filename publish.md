# Publishing `@tetrac/sdk` to npm

How to publish this package to [npmjs.com](https://www.npmjs.com). It is a
**scoped, public** package (`@tetrac/sdk`), so the steps differ slightly from an
unscoped one.

---

## 0. One-time prerequisites

1. **An npm account** — create at <https://www.npmjs.com/signup>.
2. **Access to the `@tetrac` scope.** A scope maps to a user or an org:
   - **Org scope (recommended):** create the org once at
     <https://www.npmjs.com/org/create> (name: `tetrac`), then add publishers.
   - **User scope:** if `@tetrac` is your username, no org is needed.
   If the scope doesn't exist and you don't own it, `npm publish` fails with
   `404` / `403`. Pick the scope you control, or rename `name` in `package.json`.
3. **Node 18+** and npm 9+ (`node -v`, `npm -v`).
4. **2FA** — if your account has 2FA for writes, have your authenticator ready
   (npm will prompt for a one-time password, or pass `--otp=<code>`).

---

## 1. Log in

```bash
npm login            # opens browser / prompts for credentials
npm whoami           # confirm you're authenticated
```

Make sure you're publishing to the public registry (not a private/proxy one):

```bash
npm config get registry      # should be https://registry.npmjs.org/
```

---

## 2. Pre-flight checks

The `prepublishOnly` script already runs **clean → typecheck → test → build**
automatically on publish, but run them manually first to catch issues early:

```bash
npm ci                # clean install from package-lock.json
npm run typecheck     # tsc --noEmit
npm test              # vitest (31 tests)
npm run build         # tsup → dist/ (esm + cjs + d.ts)
```

### Inspect exactly what will be published

Only `dist/`, `README.md`, and `LICENSE` ship (controlled by the `files` field
in `package.json`). Verify the tarball contents **before** publishing:

```bash
npm pack --dry-run
```

Confirm the file list contains `dist/index.js`, `dist/index.cjs`,
`dist/index.d.ts`, `README.md`, `LICENSE` — and **no** source, tests, `.env*`,
or `examples/`.

---

## 3. Set the version

npm refuses to overwrite an already-published version. Bump using SemVer — this
also creates a git commit + tag if the repo is initialized:

```bash
npm version patch     # 0.1.0 -> 0.1.1   (bug fixes)
npm version minor     # 0.1.0 -> 0.2.0   (new, backwards-compatible features)
npm version major     # 0.1.0 -> 1.0.0   (breaking changes)
```

For the very first release you can keep `0.1.0` as-is and skip this step.

---

## 4. Publish

The package sets `publishConfig.access = "public"`, so a plain publish works for
the scoped name (no need to remember `--access public`):

```bash
npm publish
# with 2FA:
npm publish --otp=123456
```

To rehearse without uploading:

```bash
npm publish --dry-run
```

### Pre-release / beta channel (optional)

Publish under a dist-tag so it isn't installed by default `@tetrac/sdk`:

```bash
npm version prerelease --preid=beta   # e.g. 0.2.0-beta.0
npm publish --tag beta
# users opt in with:  npm install @tetrac/sdk@beta
```

### Provenance (optional, CI only)

When publishing from GitHub Actions with OIDC, add `--provenance` to attach a
verifiable build attestation:

```bash
npm publish --provenance --access public
```

---

## 5. Verify the release

```bash
npm view @tetrac/sdk                 # registry metadata
npm view @tetrac/sdk version         # latest published version
```

Smoke-test in a throwaway dir:

```bash
mkdir /tmp/ttc-smoke && cd /tmp/ttc-smoke && npm init -y
npm install @tetrac/sdk
node -e "const {TtcClient}=require('@tetrac/sdk'); console.log(typeof TtcClient)"   # -> function
```

---

## 6. Push tags

If the repo is a git repo, push the commit + tag created by `npm version`:

```bash
git push && git push --tags
```

---

## Troubleshooting

| Error | Cause / fix |
| --- | --- |
| `403 Forbidden` on publish | Not a member of the `@tetrac` scope/org, or 2FA OTP missing. Check `npm whoami` and org membership. |
| `404 Not Found` (scope) | The `@tetrac` org/scope doesn't exist or you don't own it. Create the org, or change `name`. |
| `You cannot publish over the previously published version` | Bump the version (`npm version patch`). |
| `402 Payment Required` | Trying to publish a **private** scoped package without a paid plan. This package is public via `publishConfig.access`, so ensure that field is intact. |
| Tarball includes source/tests | `files` in `package.json` is the allowlist; keep it as `["dist","README.md","LICENSE"]`. |
| `ENEEDAUTH` | Run `npm login`. |

---

## Pre-publish checklist

- [x] `repository.url` in `package.json` points at the real git host
      (`git+https://github.com/tetrac-official/tetrac-ts-sdk.git`).
- [ ] Version bumped (`npm version …`) and not already on the registry.
- [ ] `npm pack --dry-run` shows only `dist/`, `README.md`, `LICENSE`.
- [ ] `npm run typecheck && npm test && npm run build` all pass.
- [ ] Logged in as a publisher for the `@tetrac` scope (`npm whoami`).
- [ ] LICENSE is correct (MIT) and `package.json` `license` matches.
