# Nomous DeepSeek Harness Fork

## Pinned upstream

- Upstream: `https://github.com/deepseek-ai/deepseek-harness.git`
- Baseline: `dsh-v0.4.0-rc.2` (`29eacede0b60be1d4943f53ab40854d55a207ffd`)
- Working branch: `nomous/main`
- Upstream tags: merge-only (`upstream` remote)

DSH is a developer-preview project and publishes no non-prerelease release at
this baseline. Every fork change must be registered in `FORK_CHANGES.md` and
`fork-changes.json`; unregistered files fail the register check.

## What this fork adds

The fork owns only behaviour that cannot be delivered through public DSH
plugins or bundle patches:

- Nomous application identity, icon, window/browser title, branding, Polish
  locale, dark default theme, and About content.
- Settings pruning and removal of DeepSeek account, onboarding/welcome,
  product analytics, telemetry, and the DeepSeek update feed.
- The server-side Supabase auth host plugin and the Electron desktop
  bootstrap/auth gate.
- Unsigned macOS arm64 packaging and manual distribution.

The case workspace, hidden legal skills, case tools/commands, storage, Case UI,
guards, audit, and export live in the external Nomous bundle
`@nomous/case-workspace-dsh` in the `nomous-dsh` repository. Do not move case
domain logic into this fork.

The fork keeps AI model names, model parameters, backend APIs, SQLite schema,
case data, and existing `nomous-opencode` behaviour unchanged. Model/provider
selection remains deployment- or profile-configured.

## Implemented shell patch summary

- **Identity/branding:** `appId` `ai.nomous.desktop`, product name/window title
  Nomous, Nomous icon set, browser title `Nomous`, sidebar brand slots,
  blank-home frame, Nomous About section, account action, dark default theme,
  and Polish first-launch locale/dictionaries (`pl`).
- **Pruning/DeepSeek removal:** disabled `deepseek-account`,
  `llm-deepseek-account`, desktop/session product telemetry, product analytics,
  `ui-settings-account`, `ui-account-notifications`, session-log upload row,
  chat import, DeepSeek onboarding/welcome dialogs, and the DeepSeek updater
  feed (coordinator source disabled, update menu/schedule removed, settings
  update group/badges removed).
- **Auth:** `@deepseek-ai/dsh-host-authentication-nomous` registers the
  `connection.authentication` provider and public `/auth/*` routes (trailing
  slash supported): sign-in/Google PKCE/recovery/reset/logout/session/assets.
  Session cookies are opaque `nomous_session` values (`HttpOnly`,
  `SameSite=Lax`, `Path=/`, `Secure` on TLS); only SHA-256 digests are stored
  in `$DSH_HOME/nomous-auth/sessions.json` (`0600`, 30-day bounded lifetime,
  overridable with `NOMOUS_SESSION_TTL_MS`). Supabase credentials resolve from
  `NOMOUS_SUPABASE_URL`/`NOMOUS_SUPABASE_ANON_KEY` with
  `SUPABASE_URL`/`SUPABASE_ANON_KEY` fallback; tokens stay server-side and
  unexpired local sessions work during Supabase outages.
  `$DSH_HOME/nomous-auth/local-credential` (`0600`) is the header-only Basic
  credential (`nomous:<value>`) for local CLI/API clients; never place it in a
  launch URL.
- **Desktop gate:** `apps/desktop-host` no longer mounts the private desktop
  credential provider; the `dsh://app` protocol bridge serves the Host Nomous
  sign-in screen until `/auth/session` is valid, then forwards only the
  `nomous_session` cookie for shell/API/WebSocket access. The parent IPC secret
  is used only for process ownership. Bypass removal is guarded by
  `apps/desktop/tests/nomous-auth-gate.spec.ts`.
- **Desktop data home isolation:** packaged Nomous resolves its DSH home to
  `$HOME/.dsh-nomous` (`%USERPROFILE%\.dsh-nomous` on Windows) when `DSH_HOME`
  is unset or blank, while a non-blank `DSH_HOME` remains the authoritative
  override. Electron `userData` (cookies, cache, Local Storage, desktop settings,
  and the single-instance lock) is `<DSH_HOME>/desktop-user-data`, never the DSH
  shared `@deepseek-ai/dsh-desktop` directory; an explicit development
  `--user-data-dir` is preserved. Nomous does not read, copy, migrate, symlink,
  mutate, or delete `~/.dsh` or the old shared Electron data; no automatic
  migration occurs. See `apps/desktop/README.md`.
- **Model/provider configuration:** no model names or parameters are changed in
  this fork. Providers remain deployment/profile-configured through DSH profile
  patches and the existing `llm-*` settings/credential surfaces; configure the
  desired provider route before model use. The packaged runtime smoke verifies
  that the configured provider listing RPC path works through the Nomous auth
  gate.

## Toolchain

Required at the pinned baseline (verified locally on 2026-12-22):

- Node.js `^24.22.3` or `>=26.13.1` (`node -v` verified: `v26.15.1`)
- Corepack-enabled pnpm `11.28.5` (`pnpm -v` verified: `11.28.5`)
- macOS arm64 for the unsigned desktop package

## Build and test runbook

Run commands from the fork root:

```sh
# Install workspace dependencies
pnpm install --frozen-lockfile

# Source typecheck and lint
pnpm run typecheck
pnpm run lint

# Build all artifacts and run the repository-wide typecheck
pnpm run build

# Build artifacts only (for local launch/tests against built packages)
pnpm run build:artifacts

# Launch the web profile from the built artifacts
pnpm run start:web

# Launch the desktop profile from the built artifacts
pnpm run start:desktop

# Focused test example
pnpm exec vitest run <path-to-test>

# Unsigned macOS arm64 desktop package
pnpm run package:desktop:mac:arm64:unsigned

# Fork register check and focused desktop auth-gate tests
node scripts/check-nomous-fork-register.mjs
pnpm exec vitest run apps/desktop/tests/web-document.spec.ts apps/desktop/tests/nomous-auth-gate.spec.ts
```

Product-repository checks are run from `nomous-dsh`:

```sh
# DSH acceptance profile (isolated temporary DSH_HOME + Supabase mock)
NOMOUS_DSH_DIR=/path/to/nomous-dsh-core npm --prefix acceptance-tests run test:dsh

# Spec validation gate
bash scripts/spec-validate.sh
```

For plugin development, the external bundle under `nomous-dsh/dsh-plugin/` is
built with its own package scripts and loaded from an isolated temporary
`DSH_HOME` profile; tests must not modify `~/.dsh/profiles/desktop`.

## Rollback

- To roll back the product shell patch, revert the registered files in
  `fork-changes.json` to the pinned upstream commit
  `29eacede0b60be1d4943f53ab40854d55a207ffd` (or reset the fork branch to
  `dsh-v0.4.0-rc.2`), then rebuild with `pnpm install && pnpm run build`.
- To roll back product deployment, do not distribute
  `nomous-0.4.0-rc.2-mac-arm64-unsigned.dmg` and remove the external
  `dsh-plugin/` bundle from the DSH profile. No `nomous-opencode`, backend,
  SQLite, case data, AI model configuration, or `~/.dsh` user profile data is
  migrated or modified by this port, so rollback requires no data migration.
- Re-run `node scripts/check-nomous-fork-register.mjs` after any rollback so the
  register matches the working tree.

## Fork change rules

- Keep shell patches in fork-owned modules and register every changed file.
- Do not commit credentials or `.env` files.
- Keep AI model names/parameters unchanged without an explicit direct user
  command.
- Preserve MIT and third-party notices and remove DeepSeek trademarks from
  product identity where required.
- Keep the existing user DSH profiles untouched in development and tests.
- Record upstream merges and the new baseline in this file and the register.

## Upstream merge and revalidation

- The manifest `fork-changes.json` is the only baseline source and the enforced
  register: `watch`, `globalWatch`, `requires` (closed eight-name gate enum),
  `auto_merge`, `watch`/`files` globs, and `### FC-xxx` merge notes in
  `FORK_CHANGES.md` are validated by `scripts/check-nomous-fork-register.mjs`.
- The merge runbook (fetch/tags, `merge/upstream-v<version>`, conflict map,
  baseline bump commit, gate, merge to `nomous/main`, tag
  `nomous-upstream-v<version>`, rollback) and the canonical baseline bump
  checklist live in `FORK_CHANGES.md`. Run
  `node scripts/ci/check-baseline-sync.mjs --core-root . --product-root <product>`
  as part of `register-check`.
- The DSH revalidation gate has eight groups: `static`, `core-tests`,
  `typert-artifacts` (hand-authored Typert artifacts), `dsh-plugin`,
  `dsh-acceptance`, `spec-validate`, `packaged-gate` (unsigned macOS arm64 DMG
  plus packaged runtime smoke), and `register-check`. Run it with
  `bash scripts/ci/gate.sh --root . --product-root <nomous-dsh>`. The fork
  gate runner defaults every child command's
  `DSH_COVERAGE_TEST_TIMEOUT_MS` to `90000` for Vitest's per-test, hook, and
  poll budgets; an explicit environment value or check override still wins.
- Cadence: every upstream `rc` or stable release is a candidate; automatic
  detection ignores `alpha` and `beta` tags and selects the newest eligible
  tag above the baseline by SemVer. Security and critical fixes are dispatched
  first; before a product release the baseline must be the newest upstream tag
  or a recorded exception. P0 approval is a human `p0-approved` by
  `@countsaintgermain`.
- `AUTO_MERGE_ENABLED=false` is the current state and stays false until N-014
  provides branch protection. Prerelease tags, conflicts, more than 500 files,
  and workflow/risk-configuration changes never auto-merge.

### CI variables, secrets, and labels

The fork-owned workflows are `upstream-sync.yml`, `merge-gate.yml`, and
`p0-approval.yml` (upstream-owned workflows are not modified):

- **Variable** `AUTO_MERGE_ENABLED` — unset or `false` until N-014 gives the
  repository branch protection. The workflows never set it themselves; only
  an allowed P1–P3 candidate can use it.
- **Variable** `NOMOUS_REPO` — repository slug of `nomous-dsh` for the product
  checkout (`<owner>/<repo>`).
- **Secret** `NOMOUS_REPO_TOKEN` — read token for that private product
  checkout. It is used only by `actions/checkout`, never echoed into artifacts
  or logs.
- **Secrets** for the stage-3 reviewer/resolver are not configured in stage 2;
  they fail closed (unavailable) when absent. No CI credential is written to
  `.ci-artifacts/`.
- **Labels** — `risk:P0`, `risk:P1`, `risk:P2`, `risk:P3`, `p0-approved`,
  `agent-reviewed`, `agent-concerns`, `agent-unavailable`,
  `skip-agent-resolve`.
- **P0 approval** — only `@countsaintgermain` may add `p0-approved`; adding it
  re-runs the merge gate (the PR `labeled` event) and the risk gate. It skips
  no test and does not enable auto-merge while `AUTO_MERGE_ENABLED` is false.
- **GitHub Free** — private repositories here have no branch protection or
  rulesets (N-014); consequently `AUTO_MERGE_ENABLED=false` and every merge is
  a manual decision after the gate.

## Packaging artifact metadata (dsh-v0.4.0-rc.2)

- Output: `apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/nomous-0.4.0-rc.2-mac-arm64-unsigned.dmg`
- Size: 274 MB (287,080,076 bytes)
- SHA-256: `c40693e6e08ab1da83cbf59d1b5b2c00c5341ba18ed3820d247ab7c1807b72e5`
- Signing/notarization: none (ad-hoc unsigned DMG); update feed: disabled.
- Packaged runtime smoke: PASS (sign-in gate, provider RPC path, bundled plugin/Office paths).
