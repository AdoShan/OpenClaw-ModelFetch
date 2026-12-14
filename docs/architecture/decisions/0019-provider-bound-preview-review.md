# ADR 0019: Provider-Bound Preview Review State

- Status: Accepted
- Date: 2026-12-14

## Context

The settings view held a pending apply plan, the selected Provider, rewrite candidates, rewrite selections and default model reference in separate closure variables. A confirmation belongs to the Provider and preview that produced it; allowing the selection or auxiliary rewrite state to drift would make the displayed review differ from the eventual apply request. The browser modal normally blocks background interaction, but that behavior was not an explicit state invariant and was not represented by the test DOM.

## Decision

`settings-view.ts` represents a pending destructive/reference review with one `PendingReview` value containing its Provider, plan, target Agent IDs, rewrite candidates, rewrite selections and default model reference. Apply consumes that value without consulting mutable Provider selection or strategy draft state. While a review is pending, the Provider selector and strategy-editing controls/actions are disabled and guarded. Confirm, cancel, dialog cancellation/close, apply failure and view disposal release the pending value.

Previews without removals or protected references continue directly to apply and do not establish a pending review.

## Consequences

- Confirmation facts have one owner and cannot drift independently across closure state or mutable strategy drafts.
- The operation wire contract and server validation remain unchanged.
- UI regression tests cover Provider binding and lock release after cancel.
- The view remains the owner of ephemeral UI state; no generic state framework or forwarding module is introduced.
