# ADR 0004: Agent Config Projection Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`listConfiguredAgentEntries` encoded the precedence between authored `agents.entries` and the runtime `agents.list` fallback, malformed-entry handling and stable sorting. It was used by model-policy synchronization, alias/reference discovery, operation summaries and session cleanup, but lived in the mixed model-fetch/network module.

## Decision

`src/agent-config.ts` owns both the authored-entry projection and the read-only configured-entry projection, plus their shared `AgentConfigEntryLike` shape. The latter may read OpenClaw's non-enumerable runtime `agents.list` fallback when authored `agents.entries` is absent, but the value is not part of the writable config draft.

All config mutations use `listAuthoredAgentEntries` and write canonical `agents.entries.<id>` paths. Runtime projection reads used to protect model references also report canonical `agents.entries.<id>` paths, so UI output does not expose an ephemeral runtime representation. The compatibility read remains until the supported OpenClaw contract proves it can be retired; it does not imply compatibility for writing `agents.list`.

## Consequences

- Agent config compatibility and ordering behavior are tested at their owning module.
- Session cleanup no longer depends on the remote model-fetch module for an Agent config read.
- Runtime-list compatibility is read-only and covered by projection tests.
- AST architecture tests require every current Agent writer to depend on the authored projection and disallow its configured/runtime projection.
