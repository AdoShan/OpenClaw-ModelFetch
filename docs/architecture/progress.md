# Architecture Governance Progress

## Goal

Reduce architectural entropy through isolated, behavior-preserving batches. Keep this objective active across batches; this log records progress, not completion.

## Worktree

- Branch: `codex/architecture-governance`
- Base: `568df5a` (`dev`, v0.2.11)
- Checkout: `/Users/adoshan/.codex/worktrees/architecture-governance/OpenClaw-ModelFetch`
- User worktree at start: clean; no user edits were carried into this branch.

## Batch Log

| Batch | Change | Evidence | Commit |
| --- | --- | --- | --- |
| 0 | Capture architecture/state map, dependency map and baseline | 131 tests and both TS checks passed. Plugin validator blocked by installed OpenClaw 2026.10.10 rejecting API requirement 2026.12.9. | N/A |
| 1 | Consolidate UI and Agent model selection in `filter-policy.ts`; remove duplicate validation in plan computation; enforce policy ownership with AST test | 135/135 tests, both TS checks, build, offline `npm ci`, and npm pack dry-run passed. Plugin build is blocked by the installed OpenClaw host/API mismatch documented above. | `eb084f8c` |
| 2 | Consolidate target-Agent ID validation, trimming and deduplication in `agent-targets.ts`; enforce all consumer imports with AST test | 138/138 tests, both TS checks, build, and npm pack dry-run passed. | `5790944e` |
| 3 | Remove optional UI DTO overlays and obsolete response-shape fallbacks; use `AffectedSession` from `schemas.ts` | 139/139 tests, both TS checks, build, and npm pack dry-run passed. `settings-view.test.ts` also passes a focused strict TypeScript check. | `d2fd0ea6` |
| 4 | Extract `listConfiguredAgentEntries` and its runtime-list fallback into `agent-config.ts`; migrate all callers and add direct compatibility tests | 143/143 tests, both TS project checks, server build, and `git diff --check` passed. Plugin bundle validation remains blocked by the installed host/API mismatch. | `87be5231` |
| 5 | Add strict TypeScript checking for every test source; align session-store and UI test doubles with the current SDK contracts | 143/143 tests, server/UI/test TypeScript checks, server build, and `git diff --check` passed. | `f7152091` |
| 6 | Define npm release version authority and contract-test plugin manifest version parity; retain independently useful descriptions | 144/144 tests, server/UI/test TypeScript checks, and `git diff --check` passed. | `74e7e4ee` |
| 7 | Consolidate runtime/factory Provider strategy source selection and migrate tool/operation consumers | 148/148 tests, server/UI/test TypeScript checks, server build, and `git diff --check` passed. Plugin bundle validation remains host/API-blocked. | `6054d7d6` |
| 8 | Enforce an acyclic production module graph and keep Control UI independent of server writers | 149/149 tests, server/UI/test TypeScript checks, and `git diff --check` passed. | `3142a8dc` |
| 9 | Generate a deterministic production import graph from AST and test the documented graph for completeness | 150/150 tests, server/UI/test TypeScript checks, and `git diff --check` passed. | `b7a83a52` |
| 10 | Enforce exact plugin discovery/runtime config-schema parity and validate representative accepted/rejected samples | 151/151 tests, server/UI/test TypeScript checks, server build, and `git diff --check` passed. | `e1e392d9` |
| 11 | Lock provider discovery timeout, response-size, page-count and response-release behavior before future module extraction | 154/154 tests, server/UI/test TypeScript checks, server build, and `git diff --check` passed. Added regression coverage for the 30-second guarded-fetch timeout, 2 MiB response limit, 100-page ceiling, and response release on success, HTTP failure, oversized payload and repeated cursor. Runtime code remains unchanged. | `1ff66e9e` |
| 12 | Separate read-only runtime Agent projection from authored Agent writes; canonicalize protected reference paths and enforce writer ownership | 159/159 tests, server/UI/test TypeScript checks, direct server TypeScript emit to `/private/tmp`, and `git diff --check` passed. `npm run build` was not run because its clean step cannot access the ignored worktree `dist/`; that directory was left untouched. | `728aa21a` |
| 13 | Extract the model-reference domain from `model-fetch.ts` into `model-references.ts`; migrate all production consumers and enforce the new ownership boundary | 160/160 tests, server/UI/test TypeScript checks, direct server TypeScript emit to `/private/tmp/model-fetch-architecture-build-13`, and `git diff --check` passed. ADR 0012 records ownership and dependencies. | `18f8673a` |
| 14 | Extract provider page parsing and model row normalization into dependency-free `model-catalog.ts`; migrate type ownership and preserve fetch safety contracts | 172/172 tests, server/UI/test TypeScript checks, direct server TypeScript emit to `/private/tmp/model-fetch-architecture-build-14`, and `git diff --check` passed. Existing `model-fetch.ts` exported symbols and signatures remain compatible through zero-logic re-exports. ADR 0013 records ownership. | `67dcc6d6` |
| 15 | Extract protected-reference review rules from `settings-view.ts` into the pure `reference-review.ts` module; remove the view's pass-through candidate accessor and enforce ownership | 180/180 tests, server/UI/test TypeScript checks, direct server TypeScript emit to `/private/tmp/model-fetch-architecture-build-15`, AST ownership/import-graph checks and `git diff --check` passed. ADR 0014 records the UI-domain boundary. | `18234db8`; progress correction follows |
| 16 | Move rewrite-plan validation from `operations.ts` into `model-references.ts`, migrate the replacement type owner and enforce the canonical boundary | 189/189 tests, server/UI/test TypeScript checks, existing end-to-end operation rejection tests, new pure validation tests, AST ownership/import-graph checks and `git diff --check` passed. ADR 0015 records rule ownership. | `709498b5` |
| 17 | Extract typed bilingual settings messages, locale choice, and exact backend error presentation from `settings-view.ts` into dependency-free `ui-messages.ts` | 198/198 tests, server/UI/test TypeScript checks, direct server TypeScript emit to `/private/tmp/model-fetch-architecture-build-17`, AST ownership and exact module graph checks, and `git diff --check` passed. ADR 0016 records ownership; host error DTO is unchanged. | `777f9212`; progress correction follows |
| 18 | Replace server-message-based conflict localization with stable operation codes preserved through a narrow public FeatureTransport adapter | 207/207 tests, server/UI/test TypeScript checks, direct server emit to `/private/tmp/model-fetch-architecture-build-18-final`, AST ownership/import-graph checks, isolated-cache npm pack dry-run, and `git diff --check` passed. Pack preview still omits Control UI assets until the existing host plugin build runs; that remains a separate tooling task. ADR 0017 records the boundary. | `0ca444eb`, `afe032b7` |
| 19 | Enforce the complete plugin build, validation and npm package asset contract | 209/209 tests, server/UI/test TypeScript checks, pack-asset checker positive/negative tests, direct host authoring build + `plugins validate --json` (`valid: true`), and an npm pack report containing both declared assets passed. The final standard `npm run plugin:validate` clean-build attempt stopped after server tsc: the host CLI emitted an installed `doctor-contracts` API mismatch warning followed by a generic failure; its Control UI assets were therefore not regenerated after clean. A retry requiring dist cleanup/rebuild was rejected, so the standard wrapper remains unverified in this environment. ADR 0018 records the intended contract. | `e3f31c27` |
| 20 | Bind destructive/reference confirmation to an immutable Provider/plan/target-Agent/rewrite snapshot; freeze strategy edits until confirm/cancel | 211/211 tests, server/UI/test TypeScript checks, `git diff --check`, and ACE code retrieval for state callers, Agent projection references, provider catalog ownership, and metadata/version authority passed. Added regressions for Provider binding, strategy input freeze and cancellation unlock. ADR 0019 records the state owner. | `5f228269` |

ACE retrieval was used for this batch, although both follow-up queries timed out and direct source inspection supplied the needed contract evidence. The installed feature client drops action `code` fields when constructing browser errors; the Gateway and public transport preserve them, so batch 18 added a plugin-owned adapter without changing the host contract. Batch 19 verified the host authoring build and package contents directly, but its standard npm wrapper remains blocked by the host CLI's opaque failure after loading an incompatible installed doctor plugin; no compatibility override was used.

Batch 20 ACE retrieval succeeded. It confirmed the pending review's split state was confined to `settings-view.ts`, the catalog parser had one canonical owner, runtime Agent projection still had several read-only consumers, and plugin version/hashed UI repetition was already governed by the relevant package/host contracts. The standard Vite bundled config loader attempted to write under `node_modules/.vite-temp` and hit `EPERM`; running Vitest with its runner config loader avoided that cache path. No build output directories were cleaned or regenerated in this batch.

## Decision Queue

- None yet. Product decisions, destructive migrations and external API changes stay queued until supported by runtime evidence and an explicit decision.

## Exit Criteria

This file does not declare the overall architecture goal complete. Continue scanning, ranking, implementing, verifying and committing independent high-value governance batches. Only close the goal after repository-wide requirements and production contracts have been audited with evidence.
