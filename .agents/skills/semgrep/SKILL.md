---
name: semgrep
description: Run the pinned Semgrep CLI to statically measure security issues (taint/injection, hardcoded secrets, OWASP Top Ten) on changed files, and interpret the SARIF output. Use ONLY when the user explicitly asks to "run semgrep", "static-analysis the diff", scan for injection/secrets, or interpret a Semgrep SARIF report. Do NOT auto-activate on generic "review my code"; Biome covers lint and style. CI is the authoritative gate; this skill is the local/agent interface.
disable-model-invocation: true
---

# Semgrep (static analysis, on-demand)

Semgrep deterministically measures injection sinks, taint flows, and hardcoded
secrets: a property a reviewer can reason about but not measure. The CI
`semgrep` job (`.github/workflows/ci.yml`) is authoritative and uploads SARIF to
the code-scanning tab; this skill is the local/agent interface.

## Invocation: pinned only

Semgrep is pinned to `1.190.0`. Run through the repo wrapper, never a bare global call:

    pnpm lint:semgrep                       # scan the default targets, write semgrep.sarif
    pnpm exec tsx scripts/gates/run-semgrep.ts <paths>    # scan specific paths
    pnpm exec tsx scripts/gates/run-semgrep.ts --error --sarif out.sarif <paths>
    pnpm lint:semgrep:baseline              # the CI gate: new findings fail, fixed ones are listed
    pnpm lint:semgrep:fp-baseline           # measure the vendored rules' precision over the probe set

The default targets are `app/`, `lib/`, `components/`, `scripts/`, the root runtime files
(`instrumentation.ts`, `next.config.ts`) and `.github/workflows/`.

Local install (optional, CI is authoritative): `pip install semgrep==1.190.0`.
If Semgrep is not installed, the wrapper exits 2 with an install hint; defer to CI.

## Rulesets

- **Vendored, content-pinned** (`.semgrep/owasp-top-ten.yml`, `.semgrep/secrets.yml`):
  the security-load-bearing rules. Edit these files to change behavior; they are
  the source of truth, immune to registry-side drift.
- **Registry-latest packs** (`p/typescript`, `p/react`, `p/nextjs`, `p/github-actions`):
  framework and workflow lint, lower stakes. The Semgrep CLI has no pack version-pinning syntax, so these
  fetch the latest registry rules (mutable); findings may drift between runs. Drift
  is accepted for the framework packs (recorded in the decision log, `docs/decisions/`). The
  security-load-bearing rules are vendored and content-pinned in `.semgrep/` for that reason.

## Interpreting SARIF

- `runs[].results[]`: each is one finding. `level` (`error`/`warning`), `ruleId`,
  `message.text`, and `locations[].physicalLocation` (file + line).
- Zero results in `--error` mode → wrapper exits 0. Any result → exits 1.
- Triage a finding as real → fix the code; false positive → add a per-line
  `// nosemgrep: <rule-id>` at the site (never a blanket disable) and record the reason in the
  commit body, since source comments are limited to machine directives.

## Hard rules

- Never disable a rule globally to clear a finding. Fix the code or justify per-line.
- Never edit fixtures under `tests/fixtures/semgrep/` to dodge a finding. They are
  the wrapper's test ground truth, run by `pnpm lint:semgrep:selftest`. `baseline.json` is the
  exception, and only through `--update --why`.
- The CI job blocks on a finding that `tests/fixtures/semgrep/baseline.json` does not hold
  (`pnpm lint:semgrep:baseline`; the decision log records why). A finding matches the baseline by
  rule, path and normalized matched code, never by line. A baseline entry the scan no longer
  reports is listed as fixed and does not fail. `--update` keeps an entry when its file had a scan
  error or was not scanned, when an error names no file, or when a rule was skipped. Fix the code first. To accept a finding, run
  `pnpm lint:semgrep:baseline -- --update --why "<reason>"` and commit the file; that is the
  owner's call, so ask. Do not run it only to clear red. The registry packs are mutable, so a pack
  update can raise a finding on old code and read as new.
- The scan reports no findings on this codebase, so the baseline is empty and the false-positive
  rate has an empty denominator. The vendored taint rule's one measured false positive (a constant
  `exec` command, which its source pattern cannot tell apart from an interpolated one) is a third of
  what it produces. `pnpm lint:semgrep:fp-baseline` measures that over the probe set and fails when
  the rules move away from the recorded behaviour.
