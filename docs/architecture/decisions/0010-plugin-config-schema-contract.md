# ADR 0010: Plugin Config Schema Contract

- Status: Accepted
- Date: 2026-12-14

## Context

The plugin validates configuration twice for distinct lifecycle reasons. OpenClaw must read `openclaw.plugin.json.configSchema` during discovery, before plugin code loads; the runtime tool entry also exposes the TypeBox schema from `src/schemas.ts`. OpenClaw's documented build updates Control UI asset metadata but does not generate the root discovery manifest or its config schema.

## Decision

Keep the root manifest schema required by OpenClaw, and keep `src/schemas.ts` as the runtime/type source. The metadata contract test validates representative valid and invalid configurations against the manifest schema and requires its canonicalized structure to equal the runtime TypeBox schema. Do not create an unsupported generation path.

## Consequences

- A config-field or validation change must update both lifecycle contracts in one change.
- CI catches structural drift and verifies that each schema accepts/rejects representative data as expected.
- The duplicate is explicit host-contract metadata, not an accidental second runtime implementation.
