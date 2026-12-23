# Fork changes

This fork carries only Nomous shell patches on top of DeepSeek Harness. The
machine-readable manifest is `fork-changes.json`.

**Baseline:** `dsh-v0.3.0-rc.4`
(`22a53e17f6b4c38096bfa655da76c46f2f9887b3`).

## Rules

- Every product patch is registered here with an `FC-xxx` entry.
- The register records changed files, upstream watch paths, required checks,
  risk levels, and human approval requirements.
- High-risk changes (auth/bootstrap, plugin host/loader, packaging, baseline
  merges, conflicts, workflow/risk configuration) require explicit human
  approval and are never auto-merged.
- Local development hacks and secrets are not product patches and are not
  registered.
- Case engine, case settings, graph, export, hidden-skill catalog, and Case
  UI remain in the external bundle in `nomous-dsh/dsh-plugin/`.

## Register

| ID | Change | Risk | Files | Required checks |
|---|---|---|---|---|
| FC-001 | Fork documentation, baseline, and change register | P3 | `NOMOUS.md`, `FORK_CHANGES.md`, `fork-changes.json`, `scripts/check-nomous-fork-register.mjs` | manual review, register check |
| FC-002 | Nomous application identity, branding assets, and unsigned macOS packaging configuration | P1 | `apps/desktop/resources/*`, `apps/desktop/scripts/*`, `apps/web/index.html`, `scripts/client-build-environment.ts` | typecheck, build, unsigned package |
| FC-003 | Nomous branding, Polish locale, dark default theme, About, account action, and settings pruning | P2 | `packages/client/locale/src/*`, `packages/client/ui-brand-official/*`, `packages/client/ui-theme/src/*`, `packages/client/ui-sidebar/src/*`, `packages/client/ui-settings-general/src/*`, `packages/client/ui-settings-models/src/*`, `packages/client/ui-conversation/src/*`, `packages/client/ui-chat/src/*`, `packages/client/ui-workspace/src/*` | build, client bundle tests, DSH shell acceptance |
| FC-004 | Nomous Supabase authentication gate, DeepSeek update-feed removal, pruning, and desktop bootstrap hardening | P0 | `packages/host/authentication-nomous/*`, `packages/bundle/web-app/*`, `apps/desktop/src/main.ts`, `web-document.ts`, `update-coordinator.ts`, `locale.ts`, `apps/desktop-host/src/index.ts`, `apps/desktop/tests/web-document.spec.ts`, `apps/desktop/tests/nomous-auth-gate.spec.ts`, workspace manifests | security review, typecheck, build, DSH auth acceptance, packaged smoke |

Run the register check from the fork root:

```sh
node scripts/check-nomous-fork-register.mjs
```
