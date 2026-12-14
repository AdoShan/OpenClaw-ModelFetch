# ADR 0016: Settings UI Message Ownership

- Status: Accepted
- Date: 2026-12-14

## Context

`settings-view.ts` contained the English and Chinese interface dictionaries, locale selection, and legacy backend-message translations alongside DOM rendering and operation lifecycle state. This made a large presentation catalog part of the view's implementation and left message-key consistency implicit in type annotations only.

## Decision

`src/ui-messages.ts` owns `InterfaceMessages`, both supported catalogs, locale selection, and exact legacy backend-error presentation. The module has no production dependencies. `settings-view.ts` imports the catalog and keeps DOM-specific application of messages. Exact backend strings are looked up directly; unknown messages remain untouched. The existing OpenClaw feature-client behavior and action error payload contract are unchanged.

## Consequences

- Message catalog changes are localized to one focused module and the shared type checks missing keys at compile time.
- Tests assert both catalogs expose the same key set, the supported locale mapping, exact translation behavior, and fallback for unknown messages.
- Stable transport error codes remain a separate decision until the host/client contract preserves them.
