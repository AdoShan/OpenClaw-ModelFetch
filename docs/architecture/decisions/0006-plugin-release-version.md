# ADR 0006: Plugin Release Version Authority

- Status: Accepted
- Date: 2026-12-14

## Context

`package.json` and `openclaw.plugin.json` both publish a version. The release workflow derives the tag version from `package.json`, while OpenClaw reads the version from the plugin manifest. A mismatch could publish a package whose host-visible identity reports another release.

The package description is developer-facing; the manifest description is host/plugin-facing. Their current values intentionally differ and should not be mechanically unified.

## Decision

`package.json` is authoritative for the npm release version. `openclaw.plugin.json` retains its required version copy, and a Vitest contract check requires the two versions to match. Descriptions remain independently owned. Do not add a build-time generation layer unless the host/package tooling provides a supported manifest-generation contract.

## Consequences

- Version drift fails the existing CI test step before publishing.
- Audience-specific descriptions remain distinct.
- Other manifest fields remain owned by the host manifest until a separate tooling contract establishes otherwise.
