# ADR 0017: Stable Operation Error Codes

- Status: Accepted
- Date: 2026-12-14

## Context

The OpenClaw session-action wire contract preserves an optional string `code` beside the human-readable `error`. The Gateway forwards both. The public Control UI `FeatureTransport` returns that wire result, but `createFeatureClient` reduces a rejected result to `Error(error)` and discards `code`. The settings UI previously localized five confirmation conflicts by exact Chinese backend-message lookup.

## Decision

`operation-errors.ts` owns stable Model Fetch action codes, the canonical Chinese fallback messages, and the typed operation error. Server operation handlers continue to return the existing `{ ok: false, error, code }` shape and retain the same human-readable messages. `feature-client.ts` wraps the public host transport and turns coded Model Fetch action failures into typed errors before delegating all feature behavior to the SDK client. `ui-messages.ts` selects localized copy by stable code and references the canonical fallback text for Chinese; unknown codes and uncoded host errors retain their original messages.

## Consequences

- Gateway action shape and existing human-readable messages remain compatible.
- The view does not duplicate the SDK feature-client implementation.
- Error code ownership and localized presentation are separately testable.
- Host changes to error message wording no longer affect localization for the coded confirmation failures.
- Transport behavior remains tied to the public `FeatureTransport` contract; regression tests cover the SDK adapter boundary.
