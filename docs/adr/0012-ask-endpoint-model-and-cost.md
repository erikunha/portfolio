# 0012. The ask endpoint has one model, a cost cap and a kill switch that fails safe

Date: 2026-12-15
Status: Superseded in part by 0026 (budget when Redis is down)
Locks: `/api/ask` runs `anthropic/claude-haiku-5.5` through the AI Gateway with thinking disabled and no sampling parameters; the system instructions carry the ephemeral prompt cache; a monthly token budget caps spend; `ASK_ENABLED` serves only for `true` or an unset or blank value
Log: [2026-05-13 monthly hard cap](../decisions/2026-05.md#2026-05-13-60f2), [2026-05-18 kill switch as an env var](../decisions/2026-05.md#2026-05-18-8fe3), [2026-07-17 budget is 3,000,000 tokens](../decisions/2026-07.md#2026-07-17-6ce2), [2026-11-12 Haiku 5.5](../decisions/2026-11.md#2026-11-12-281c), [2026-12-13 kill switch fails safe](../decisions/2026-12.md#2026-12-13-8766)

## Context

The endpoint spends money per visitor question. The first record set a hard monthly cap and a graceful 503. The kill switch began as an off-by-keyword list, and a misspelled value left the route on. The model moved to Haiku 5.5 on cost, with thinking off.

## Decision

- One model string lives in `features/ask/server/model.ts`. A model change is a measured decision with an eval run, not a string swap.
- The monthly budget reserves tokens before the call and settles after it. When Redis is down, the cap fails open and logs once.
- Any `ASK_ENABLED` value other than `true` (case and space ignored) or an unset or blank value answers 503 before the limiters.
- The system prompt renders the facts of `content/ask-facts.ts`. A change to the corpus, the calibration, the runner or the prompt runs `pnpm ask:eval`.

## Consequences

- A typo in the kill switch refuses the route, never opens it.
- Every refusal path carries visitor-language copy and a retry hint.

## Revisit triggers

- The Gateway stops reporting the cache-token breakdown.
- A cheaper model passes the eval corpus and the calibration cases at the same score.
- The monthly spend reaches the cap in a normal month.
- Abuse needs a response in under 90 seconds. Move the flag to Redis.

## Enforced by

- `features/ask/server/preflight.test.ts` and `features/ask/server/budget.test.ts`.
- `pnpm ask:eval` for the model and the prompt.
- The `AI Eval` check (`.github/workflows/ai-eval.yml`) for a pull request that changes the LLM path.
