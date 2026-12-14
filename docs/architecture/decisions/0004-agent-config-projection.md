# ADR 0004: Agent Config Projection Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`listConfiguredAgentEntries` encoded the precedence between authored `agents.entries` and the runtime `agents.list` fallback, malformed-entry handling and stable sorting. It was used by model-policy synchronization, alias/reference discovery, operation summaries and session cleanup, but lived in the mixed model-fetch/network module.

## Decision

`src/agent-config.ts` owns the Agent config entry projection and its `AgentConfigEntryLike` shape. Every consumer imports the projection from that module; `model-fetch.ts` no longer re-exports or defines it. The historical `agents.list` fallback stays until the supported OpenClaw contract proves it can be retired.

## Consequences

- Agent config compatibility and ordering behavior are tested at their owning module.
- Session cleanup no longer depends on the remote model-fetch module for an Agent config read.
- Runtime-list compatibility remains explicit rather than being removed without a host-version guarantee.
