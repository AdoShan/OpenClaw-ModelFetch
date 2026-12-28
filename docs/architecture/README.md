# Architecture Map

This map describes the current repository after the recorded governance batches. The automated architecture test derives the production import graph from source AST; keep the ownership descriptions and forbidden UI-to-server boundary aligned with it.

## Module and Dependency Map

```text
src/agent-config.ts
src/agent-targets.ts
src/agent-tool.ts
  -> src/model-fetch.ts
  -> src/model-references.ts
  -> src/model-replacement.ts
  -> src/provider-strategy.ts
  -> src/schemas.ts
  -> src/session-cleanup.ts
src/contract.ts
  -> src/schemas.ts
src/control-ui.ts
  -> src/settings-view.ts
src/feature-client.ts
  -> src/contract.ts
  -> src/operation-errors.ts
src/filter-policy.ts
  -> src/schemas.ts
src/index.ts
  -> src/agent-tool.ts
  -> src/model-fetch.ts
  -> src/operations.ts
  -> src/schemas.ts
src/model-catalog.ts
src/model-fetch.ts
  -> src/agent-config.ts
  -> src/agent-targets.ts
  -> src/filter-policy.ts
  -> src/model-catalog.ts
  -> src/model-references.ts
  -> src/provider-strategy.ts
  -> src/schemas.ts
src/model-references.ts
  -> src/agent-config.ts
  -> src/schemas.ts
src/model-replacement.ts
  -> src/model-catalog.ts
  -> src/model-fetch.ts
  -> src/model-references.ts
  -> src/schemas.ts
src/operation-errors.ts
src/operations.ts
  -> src/agent-config.ts
  -> src/agent-targets.ts
  -> src/agent-tool.ts
  -> src/contract.ts
  -> src/model-catalog.ts
  -> src/model-fetch.ts
  -> src/model-references.ts
  -> src/model-replacement.ts
  -> src/operation-errors.ts
  -> src/provider-strategy.ts
  -> src/schemas.ts
  -> src/session-cleanup.ts
src/provider-strategy.ts
  -> src/agent-targets.ts
  -> src/schemas.ts
src/reference-review.ts
  -> src/schemas.ts
src/schemas.ts
  -> src/model-catalog.ts
src/session-cleanup.ts
  -> src/agent-config.ts
  -> src/schemas.ts
src/settings-view.ts
  -> src/agent-targets.ts
  -> src/feature-client.ts
  -> src/filter-policy.ts
  -> src/model-catalog.ts
  -> src/schemas.ts
  -> src/ui-messages.ts
src/ui-messages.ts
  -> src/model-catalog.ts
  -> src/operation-errors.ts
```

`agent-config.ts` projects authored and legacy Agent entries without copying the source draft. `model-fetch.ts` owns filter/config behavior, Agent synchronization, endpoint construction, guarded HTTP, pagination, response-size limits and authentication lookup; its exports retain the catalog's historical module-level symbols as compatibility re-exports. `model-catalog.ts` owns Provider/Model types plus provider response page parsing and row normalization. It records which specification fields the remote explicitly supplied so an existing model can be refreshed without overwriting locally authored fields. `model-references.ts` owns backend model-reference discovery, alias resolution, protection, rewrite application and validation against a freshly computed plan, metadata migration, and default-model resolution. `reference-review.ts` remains available for compatibility with prior UI-domain helpers, while the current settings view presents protected models inline and keeps them automatically. `operation-errors.ts` owns stable action failure codes, their canonical Chinese fallback text, and the typed operation error. `feature-client.ts` wraps the public OpenClaw `FeatureTransport` and restores coded action errors before the SDK client turns them into plain errors. `ui-messages.ts` owns the settings UI's typed English/Chinese message catalogs and locale choice, plus presentation keyed by operation error code. `operations.ts` coordinates re-fetch, fingerprint validation and write workflows. `model-replacement.ts` owns shared final-draft writes and conflict retry. `session-cleanup.ts` owns session discovery and stale selection resets. The browser UI uses the operation contract and owns ephemeral interaction state.

`provider-strategy.ts` resolves saved filter and target-Agent settings together from one source. A runtime `plugins.entries.model-fetch.config.providers` map takes precedence as a whole; factory configuration is a fallback only when that runtime provider map is absent. A missing provider within a present runtime map does not inherit factory settings.

`architecture-boundaries.test.ts` derives local production imports and rejects cycles. It also prohibits `control-ui.ts` and `settings-view.ts` from importing `agent-tool.ts`, `model-fetch.ts`, `model-replacement.ts`, `operations.ts`, or `session-cleanup.ts`; add an exception only with a deliberate runtime contract and an ADR.

## State Ownership

| State | Authority | Plugin behavior |
| --- | --- | --- |
| Provider definitions and configured model lists | OpenClaw `models.providers` config | Reads them; mutates a provider's model list only through final config-draft replacement |
| Saved filters and target Agents | `plugins.entries.model-fetch.config.providers` | Reads the saved strategy, writes only the selected Provider strategy |
| Agent defaults, model entries and allowlists | OpenClaw Agent config | Synchronizes provider-scoped model references without claiming ownership of other providers or wildcard rules |
| Explicit model consumers | OpenClaw config fields across tools, agents, hooks, channels and TTS | Protects or rewrites references through the model-reference walker |
| Session model selection and lock | OpenClaw session store | Discovers affected entries and rechecks lock/current selection before patching |
| Drafts and fetched lists | Control UI view instance | Keeps these transient in memory, scoped by Provider and view lifecycle |
| Pending model changes | `ModelChanges` in `src/settings-view.ts` | Recomputes additions, specification updates, removals and reference-protected models whenever the fetched list or filter changes; the apply action re-fetches and validates the plan before writing |
| Operation input/output shapes | `src/schemas.ts` | Derives TypeScript types from runtime schemas in `src/contract.ts`; UI uses those required DTO types without local compatibility shadows |
| Plugin discovery config validation | `openclaw.plugin.json` (pre-runtime host contract), mirrored by `src/schemas.ts` at runtime | `src/plugin-metadata.test.ts` validates sample configurations against both and enforces full structural parity; OpenClaw does not generate the root manifest schema |
| Plugin release version | `package.json` owns the npm release version; `openclaw.plugin.json` repeats it for the host | `src/plugin-metadata.test.ts` enforces version equality; package and host descriptions remain independently owned because they target different audiences |

## Baseline Findings

| Concern | Current locations | Governance direction |
| --- | --- | --- |
| Filter matching and regex validation | `src/filter-policy.ts`; UI/error presentation in `src/settings-view.ts` | The matching policy has one domain implementation; `src/architecture-boundaries.test.ts` enforces its consumers |
| Target Agent normalization | `src/agent-targets.ts`; config, operation and UI consumers | The normalizer preserves first-seen order, and the architecture test enforces every consumer |
| Saved Provider strategy source | `src/provider-strategy.ts` | Filter and target Agents share one runtime-versus-factory source decision; tests cover precedence and no per-field fallback |
| Agent list compatibility | Authored `agents.entries` and read-only runtime `agents.list` projection in `src/agent-config.ts` | Writers use authored entries only; runtime reference reads report canonical `agents.entries.<id>` paths. Keep the read fallback until the supported-host contract permits retirement |
| Model-reference discovery and rewrite | `src/model-references.ts` | One authoritative path walker and migration implementation; consumers depend on this domain module instead of the network/config module |
| Provider response normalization | `src/model-catalog.ts`; HTTP and safety orchestration in `src/model-fetch.ts` | One pure catalog parser/mapping module; transport bounds remain owned by the fetch operation and are contract-tested |
| Model replacement and conflict retries | `src/model-replacement.ts` used by tool and UI operations | Shared implementation already exists; preserve the common final-draft path |
| Error localization | Stable codes in `src/operation-errors.ts`; bilingual presentation in `src/ui-messages.ts`; SDK transport adapter in `src/feature-client.ts` | Action failures retain `{ ok:false, error, code }` and their human-readable messages; UI localizes known codes without parsing server copy |
| Plugin metadata | `package.json` (npm release version), `openclaw.plugin.json` (host manifest), `src/schemas.ts` (runtime config validation) | Version and discovery/runtime config schema copies are contract-checked; differing descriptions are intentional audience-specific metadata |
| Build validation | npm scripts and CI; local OpenClaw host is pinned to 2026.10.10 | Record host/API mismatches; do not infer plugin validation success from build success |

## Verification Baseline

At commit `568df5a`, the pre-change worktree passed 131 tests and both TypeScript project checks. The installed 2026.10.10 CLI reports an installed-plugin API requirement of 2026.12.9 during discovery; this does not prevent the plugin authoring validator from passing. `npm run build` compiles the server only. `plugin:validate` owns the server and hashed Control UI builds plus metadata validation, and the CI/publish pack report check requires every manifest-declared UI asset to be present in the npm package.
