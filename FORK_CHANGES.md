# Fork changes

This fork carries only Nomous shell patches on top of DeepSeek Harness. The
machine-readable manifest is `fork-changes.json`; this file is the human
rationale and the merge runbook.

**Baseline:** `dsh-v0.4.0-rc.2`
(`29eacede0b60be1d4943f53ab40854d55a207ffd`).

## Rules

- Every product patch is registered in `fork-changes.json` with an `FC-xxx`
  entry and a matching `### FC-xxx` section below.
- The manifest baseline is the single source of truth. The checker reads the
  tag and commit from `fork-changes.json`; do not hardcode a baseline elsewhere.
- High-risk changes (auth/bootstrap, plugin host/loader, packaging, baseline
  merges, conflicts, workflow/risk configuration) require explicit human
  approval and are never auto-merged.
- Local development hacks and secrets are not product patches and are not
  registered.
- Case engine, case settings, graph, export, hidden-skill catalog, and Case
  UI remain in the external bundle in `nomous-dsh/dsh-plugin/`.

## Register v2 fields

- `baseline` — `{ tag, commit, upstream }`; the only source for the checked
  diff range. `dsh-v<version>` minus the prefix is the DSH version.
- `globalWatch` — non-empty upstream paths whose change can break the fork even
  though the fork does not patch them.
- `localOnly` — explicit list of local-only paths excluded from the register.
- `entries[]` — `id`, `title`, `risk` (P0–P3), `watch` (upstream paths whose
  change raises this entry's risk; may be empty for a documentation-only
  entry), `owners`, `requires` (closed gate enum), `auto_merge`
  (`allow`/`deny`), and `files` (registered paths/globs). Optional `commits`
  and `tests` carry evidence.

`requires` is a closed enum of gate groups: `static`, `core-tests`,
`typert-artifacts`, `dsh-plugin`, `dsh-acceptance`, `spec-validate`,
`packaged-gate`, `register-check`. A P0 entry and any entry that owns workflow
or risk-configuration paths must use `auto_merge: deny`.

The `typert-artifacts` group rebuilds the hand-authored `dsh-plugin`
`lib/typert.host.js` and `lib/typert.remote.js`, typechecks them against the
candidate `@deepseek-ai/dsh-typert-protocol`, and runs the Remote contract test.
The reviewer must also record the upstream Typert-protocol diff review for the
candidate in the PR evidence; the generator is workspace-bound and these
artifacts stay hand-authored.

## Register

| ID | Change | Risk | Main files | Required gates |
|---|---|---|---|---|
| FC-001 | Fork documentation, baseline, and change register | P3 | `NOMOUS.md`, `FORK_CHANGES.md`, `fork-changes.json`, `scripts/check-nomous-fork-register.mjs` | register-check |
| FC-002 | Nomous application identity, branding assets, and unsigned macOS packaging configuration | P1 | `apps/desktop/resources/*`, `apps/desktop/scripts/*`, `apps/web/index.html`, `scripts/client-build-environment.ts` | static, core-tests, dsh-acceptance, packaged-gate, register-check |
| FC-003 | Nomous branding, Polish locale, dark default theme, About, account action, and settings pruning | P2 | `packages/client/locale`, `ui-brand-official`, `ui-theme`, `ui-sidebar`, settings, chat, workspace | static, core-tests, dsh-plugin, dsh-acceptance, spec-validate, register-check |
| FC-004 | Nomous Supabase authentication gate, DeepSeek update-feed removal, pruning, and desktop bootstrap hardening | P0 | `packages/host/authentication-nomous/*`, `packages/bundle/web-app/*`, `apps/desktop/src/*`, `apps/desktop-host/src/index.ts`, workspace manifests | all eight groups |
| FC-005 | DSH fork upstream automation, revalidation gate, and workflows | P0 | `.github/workflows/**`, `scripts/ci/**`, register tests, `.gitignore` | all eight groups |

Run the register check from the fork root:

```sh
node scripts/check-nomous-fork-register.mjs
```

The checker validates the schema, the closed `requires` enum, the glob grammar,
unregistered files, baseline tag/commit agreement, and the `### FC-xxx`
documentation sections with their merge notes. `register-check` additionally
runs the cross-repository baseline consistency check.

## Merge runbook

### Baseline bump checklist

Read the baseline from `fork-changes.json` and update every copy named here in
the same bump commit. Derived values are read at runtime; the remaining
hand-written copies are checked by `scripts/ci/check-baseline-sync.mjs`.

| # | Location | Repo | How |
|---|---|---|---|
| 1 | `fork-changes.json` `baseline.{tag,commit,upstream}` | core | source of truth |
| 2 | `FORK_CHANGES.md`, `NOMOUS.md` baseline lines | core | hand-written, checked |
| 3 | `scripts/check-nomous-fork-register.mjs` | core | derives from manifest; no literal |
| 4 | `NomousAbout.tsx` | core | derives from `DSH_CLIENT_VERSION` |
| 5 | root and all dsh-family workspace `package.json` versions | core | supplied by the upstream release bump; verify all equal the version |
| 6 | `pnpm-lock.yaml` | core | follows the upstream merge |
| 7 | `dsh-plugin/package.json` `engines.dsh`, `@deepseek-ai/dsh-*` peer/dev pins | product | hand-written, checked |
| 8 | `dsh-plugin/package-lock.json` | product | regenerated with npm |
| 9 | `dsh-plugin/scripts/check-boundary.mjs` | product | reads `engines.dsh`; no literal |
| 10 | `dsh-plugin/scripts/smoke.mjs` | product | reads the package value |
| 11 | `dsh-plugin/README.md`, `dsh-plugin/DSH-PORT.md`, `TEST-PLAN.md` | product | hand-written, checked |
| 12 | `acceptance-tests/step-definitions/dsh-nomous-shell.js` baseline constants | product | read the fork manifest at run time; literal expression strings stay on this checklist |
| 13 | `acceptance-tests/support/dsh.js` message | product | no version literal |
| 14 | `openspec/changes/nomous-dsh-port/specs/dsh-nomous-shell/spec.md` and the `dsh-case-plugin` spec baseline mention | product | hand-written, checked; update only as a bump step |
| — | ADR-0031/0034/0035, `BACKLOG.md`, `TRANSFER_DSH.md`, archived evidence | both | historical; never bumped |

### Step by step

1. `git fetch upstream --tags`, verify `git rev-parse dsh-v<version>^{commit}`
   equals the recorded upstream commit, and record the tag and commit.
2. From a clean tree, create `git switch -c merge/upstream-v<version> nomous/main`.
3. Merge the upstream tag with `git merge --no-ff --no-edit dsh-v<version>`
   (message `merge: upstream dsh-v<version> into nomous/main`). Resolve a
   conflict with the intent of the FC entries whose `files`/`watch` match the
   path (plus `globalWatch`); the candidate is P0.
4. On the same merge branch **before any gate**, commit the baseline bump:
   `chore(fork): align <version> docs, gates, and register`. It updates every
   baseline checklist site. Do not bump after the gate: the register diff must
   be measured against the new baseline, otherwise every upstream file is
   unregistered.
5. Run the revalidation gate from the candidate checkout:
   `bash scripts/ci/gate.sh --root . --product-root <nomous-dsh>`, classify
   the risk, and attach the evidence.
6. Push the branch, open the PR `Upstream dsh-v<version>`, and add
   `risk:P0`–`risk:P3`. A P0 PR needs `p0-approved` by `@countsaintgermain`.
7. Merge to `nomous/main` with a merge commit, create
   `nomous-upstream-v<version>` on the merged commit, push it, and record the
   merge commit, evidence manifest, unsigned package metadata, and baseline.

### Rollback

- Restore the previous `nomous-upstream-v<version>` tag or revert the merge on
  a new commit. Never force-push `nomous/main`.
- Restore the baseline at every checklist site (manifest first), re-run
  `node scripts/check-nomous-fork-register.mjs` and
  `node scripts/ci/check-baseline-sync.mjs --core-root . --product-root <product>`.
- No data migration is required: this process changes repository and CI state
  only and does not touch `~/.dsh` profiles, case data, the backend, or model
  configuration.

## Cadence and approval

- Every upstream `rc` or stable release, including a prerelease
  `dsh-v…-rc.N`, is a merge candidate. Automatic detection ignores `alpha` and
  `beta` tags and selects the newest eligible tag above the manifest baseline
  by SemVer precedence; detection follows upstream git tags, not npm
  dist-tags.
- Security and critical fixes are fast-tracked by a manual
  `workflow_dispatch` naming the tag. Before a product release, the baseline
  must be the newest upstream tag or the release record must state an accepted
  exception.
- P0 and high-risk candidates are a human decision by the maintainer
  `@countsaintgermain` via `p0-approved`; the approval re-runs the risk gate and
  skips no test. Conflicts, more than 500 files, workflow/risk-configuration
  changes, prerelease tags, and gate failures never auto-merge.
- `AUTO_MERGE_ENABLED=false` is the current state and must stay false until
  N-014 provides branch protection. The initial `upstream-sync` and
  `merge-gate` workflows only detect, gate, and report; they never enable an
  auto-merge.

## Adding a fork change

1. Add an `FC-xxx` entry to `fork-changes.json` with `id`, `title`, `risk`,
   `watch`, `owners`, `requires`, `auto_merge`, and `files` (plus optional
   `commits`/`tests`).
2. Add a `### FC-xxx` section below with non-empty `**Intent:**`,
   `**Why a fork patch:**`, and `**Merge notes:**`.
3. Run `node scripts/check-nomous-fork-register.mjs` and add file globs until it
   reports zero unregistered files.
4. Run the required gate groups; update `baseline` only through the bump
   checklist.
5. Commit the code and the register together.

### FC-001 — Fork documentation, baseline, and change register

**Intent:** keep the fork documentation, baseline, change register, and its
checker current so every patch is visible and mergeable.

**Why a fork patch:** the manifest-driven register, its closed gate contract,
and the merge notes are Nomous governance and do not exist upstream.

**Merge notes:** the baseline comes only from `fork-changes.json`; refresh the
documentation and the baseline checklist with it. Watch for upstream changes
to repository docs that the About screen or runbook quotes. Never edit an
accepted ADR; supersede it.

### FC-002 — Nomous application identity, branding assets, and unsigned macOS packaging configuration

**Intent:** keep the Nomous application identity, icon set, window and
browser title, and unsigned macOS arm64 packaging configuration.

**Why a fork patch:** plugins cannot change Electron product identity,
packaging, or the unsigned macOS package.

**Merge notes:** upstream changes under `apps/desktop/scripts/`,
`apps/desktop/resources/`, `apps/web/index.html`, or
`scripts/client-build-environment.ts` can change the packaging path, version
stamps, or signing hooks. Re-run static, core-tests, DSH acceptance, and the
unsigned packaged gate; re-record the DMG path, size, and SHA-256.

### FC-003 — Nomous branding, Polish locale, dark default theme, About, account action, and settings pruning

**Intent:** keep the Nomous brand and Polish first-launch locale, dark default
theme, About content, account action, and pruned settings surfaces.

**Why a fork patch:** the product identity, locale defaults, and the DeepSeek
account/telemetry settings removals are specific to Nomous.

**Merge notes:** upstream locale keys, UI slots, theme defaults, settings
pages, chat and workspace components change often. If a localized key or slot
disappears, re-add the Nomous surface rather than dropping the feature. Run
static, core-tests, the dsh-plugin suite, DSH shell acceptance, and
spec-validate.

### FC-004 — Nomous Supabase authentication gate, DeepSeek update-feed removal, pruning, and desktop bootstrap hardening

**Intent:** keep the server-side Supabase session boundary (host plugin,
`/auth/*` routes, `0600` session store, `nomous_session` cookie), the desktop
sign-in gate, DeepSeek account/telemetry/update removal, and the dedicated
Nomous desktop data home (default `$HOME/.dsh-nomous`, Electron `userData` at
`<DSH_HOME>/desktop-user-data`) that isolates the app from DSH state and its
single-instance lock.

**Why a fork patch:** upstream has no Supabase auth boundary and keeps the
private desktop credential, DeepSeek account, telemetry, and update feed that
the product removes. Upstream also defaults desktop data to the shared
`~/.dsh` home and the `@deepseek-ai/dsh-desktop` Electron user-data directory;
Nomous must not read, migrate, or lock against an installed DSH app.

**Merge notes:** this is the highest-risk patch. Upstream changes to the auth
provider contract, `ConnectionAuthentication`, the desktop bootstrap
credential, `/auth/*` route admission, cookie handling, bundled web-app
composition, or packaging can re-open a bypass. A bypass is a P0 regression.
Keep `apps/desktop/tests/nomous-auth-gate.spec.ts` and
`apps/desktop/tests/web-document.spec.ts` green. The home-isolation guard
(`apps/desktop/src/nomous-home.ts`, `paths.ts`, and `main.ts` startup order)
must keep the packaged default at `~/.dsh-nomous`, keep explicit `DSH_HOME`
authoritative, and leave development `--user-data-dir` alone; do not restore
the upstream shared roots. Keep `apps/desktop/tests/nomous-home.spec.ts`,
`main-startup.spec.ts`, and the focused acceptance scenarios green, run all
eight gate groups, and get explicit P0 approval before merging.

### FC-005 — DSH fork upstream automation, revalidation gate, and workflows

**Intent:** keep the portable DSH upstream merge pipeline, the eight-group
revalidation gate, the fork-owned `upstream-sync`/`merge-gate`/`p0-approval`
workflows, and the register/baseline checks that guard them.

**Why a fork patch:** upstream has no Nomous risk-tiered merge policy, DSH
acceptance gate, baseline reconciliation, or P0 approval workflow.

**Merge notes:** this entry is P0 and never auto-merges. Any change to
`.github/workflows/**`, `scripts/ci/**`, the gate enum, the risk classifier, or
the label/approval code can weaken the safety net: run all eight gate groups,
keep `AUTO_MERGE_ENABLED=false` until N-014 branch protection exists, and get
explicit P0 approval. Do not add a path that lets a workflow set the flag
itself.
