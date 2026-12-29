## Summary

<!-- What changed and why. 2-3 bullets: give the reviewer the context, don't just restate the title. -->
<!-- Link issues this resolves, e.g. "Closes #123" / "Fixes #123". Omit if none. -->

-
-

## Type of change

- [ ] `feat`: new functionality
- [ ] `fix`: bug fix
- [ ] `refactor`: no behaviour change
- [ ] `perf`: performance improvement
- [ ] `chore` / `ci` / `docs`: non-functional
- [ ] breaking change: describe the impact, migration and rollback in Summary

## Test plan

<!-- What must be true: "Done means verified" in AGENTS.md. -->

- [ ] Staged checks passed. List the related tests or explain an empty selection.
- [ ] Describe indirect effects, the extra checks run for them and any gaps.
- [ ] Link the GitHub Actions results for the final revision before merge.
- [ ] New behaviour covered by tests
- [ ] Evidence attached where it applies (output / screenshots / before and after / benchmark)

## Visual changes

<!-- Delete if no UI changes. Attach BEFORE / AFTER screenshots or a short recording. -->

- [ ] Before / after screenshots (or recording) attached
- [ ] Checked in a browser at 320, 375, 390, 412, 768, 1024 and 1280 wide
- [ ] Visual-regression baselines regenerated (if a section captured by `tests/visual/visual.spec.ts` or `tests/e2e/layout/design-system-components.spec.ts` changed)
- [ ] No visual regressions introduced

## Checklist

- [ ] No hardcoded hex values / magic numbers (token boundary)
- [ ] No `use client` added without necessity (RSC drift)
- [ ] Client code cost measured in the sum (`pnpm bundle-check`) and per route (`pnpm route-js-check`), with the room measured on `main`; `pnpm gates:flight-payload` when text or a prop is added to the home
- [ ] A11y impact considered (axe-core will gate in CI)
- [ ] If performance-affecting: bundle-size delta + Lighthouse/CWV before and after noted
- [ ] Security impact considered (no secrets, input validated, rate limits intact)
- [ ] Docs, diagrams and screenshots that describe the change are updated
- [ ] Reversible: a rollback path exists (revert SHA, or an ADR reversibility note)
- [ ] ADR added to `docs/adr/` and `pnpm decisions:index` run, if this changes architecture
