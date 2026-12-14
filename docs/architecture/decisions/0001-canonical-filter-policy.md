# ADR 0001: Canonical Filter Policy

- Status: Accepted
- Date: 2026-12-14

## Context

The Agent tool selected models in `src/model-fetch.ts`, while the Control UI independently compiled regexes and selected model IDs in `src/settings-view.ts`. Their ordinary behavior matched, but edge behavior already differed: the backend trimmed IDs and manual IDs and discarded blank/duplicate remote IDs, while the UI compared raw IDs and retained duplicate rows in its intermediate result. Invalid-regex messages also had separate presentation and operation requirements.

## Decision

`src/filter-policy.ts` is the sole owner of filter evaluation, manual-whitelist precedence, ID trimming, duplicate suppression, and regex validation. The Agent-facing wrapper retains its established error message. The Control UI retains localized presentation but consumes the domain error's field and detail. Selection's effect on configured rows remains a UI projection concern, not a second remote-selection policy.

An AST-based regression test ensures both consumers import the canonical policy and do not construct competing `RegExp` policies.

## Consequences

- Changing filter semantics is localized to one domain function and its focused tests.
- UI and Agent selection are aligned for whitespace, duplicate IDs and manual IDs.
- The UI's error language remains localized without making the domain module depend on browser APIs or presentation strings.
- Future normalization changes must update the ADR and behavior tests rather than silently introducing another selector.
