# Engineering Audit

This audit separates repository checks from workflow conventions. See [engineering-standards](./engineering-standards.md) for the check map.

## Enforcement boundaries

| Area              | Current mechanism                                                                                        | Limit                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Commit safety     | `.husky/pre-commit` runs Biome and staged gitleaks; `commit-msg` runs commitlint                         | Hooks can be bypassed; CI supplies independent checks                   |
| Push safety       | `.husky/pre-push` checks the remote main ref, branch name and `pnpm verify`                              | Runtime browser gates are a manual pre-PR step                          |
| Documentation     | `check:doc-drift` checks the `ARCHITECTURE.md` tree and the `pnpm` scripts docs name; component-docs checks pages                        | Neither validates every prose claim                                     |
| Review            | `REVIEW.md` defines what a review reports; `claude-review` applies it on request                      | Nothing forces the review to run; the merge decision stays with the owner |
| Product AI        | `ask:eval` runs calibration and corpus checks                                                            | the `AI Eval` check in `ai-eval.yml` runs it on an open pull request that carries the `ai-eval` label, once per LLM content hash, with credentials |
| Security analysis | gitleaks blocks on secrets; Semgrep uploads findings                                                     | The Semgrep scan is report-only; its report and fixture checks can fail |

## Gaps to consider

### A1: Documentation checks cover structure, not meaning

A tree or heading can be correct while a described component, route or gate is wrong. Compare factual claims with source during review.

### A2: Pre-PR checks are procedural

There is no project hook requiring a plan-review PASS or a completed local review. `AGENTS.md` asks for the plan check; how an engineer reviews locally is their own choice. Git hooks and CI do not prove that either happened.

### A3: Client naming has explicit exceptions

`scripts/gates/check-client-naming.ts` scans `app`, `components` and `lib`. It accepts `*.client.tsx`, `*.client.ts`, files under a `client` directory and Next error boundaries. It does not scan `design-system`, where `Field.tsx` has a client directive.

### A4: Browser checks depend on path classification

CI uses `scripts/ci/detect-changes.ts` to decide whether app, UI and AI jobs run. New source locations must be included in the appropriate filters. `check:detect-changes-paths` checks filter paths, but cannot infer every semantic dependency.

## Improvement map

```mermaid
flowchart TD
    subgraph source["Source and configuration"]
        a1["A1 prose claims need source comparison"]
        a3["A3 naming exceptions need explicit scope"]
    end
    subgraph workflow["Workflow boundaries"]
        a2["A2 local review and dispatch are conventions"]
        a4["A4 runtime jobs depend on path filters"]
    end
    a1 --> review["Review current source"]
    a3 --> review
    a2 --> checklist["Follow the pre-PR checklist"]
    a4 --> filters["Verify change classification"]
```

These are source-level findings. They do not establish current GitHub protection settings or deployed service health.
