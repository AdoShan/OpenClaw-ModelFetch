# ADR 0018: Plugin Package Build Contract

- Status: Accepted
- Date: 2026-12-14

## Context

The package has two generated runtime surfaces: TypeScript server output under `dist/` and host-built, content-hashed Control UI assets referenced by `openclaw.plugin.json`. `npm run build` cleans and emits only the server. OpenClaw's `plugins build` produces the UI assets and updates package/host manifest metadata. CI and publish workflows previously ran `plugin:build` and then `plugin:validate`, even though validation already invokes the build. `prepublishOnly` ran only the build. A successful npm pack dry run did not assert that the host manifest's hashed browser assets were included.

## Decision

`npm run plugin:validate` is the complete build-and-validation entry point for CI, publish, and `prepublishOnly`. CI and publish workflows do not call `plugin:build` separately before their explicit validation gate. The npm publish lifecycle runs `prepublishOnly` as an additional last-mile validation. After the explicit workflow validation, both workflows pipe `npm pack --dry-run --json` into `scripts/assert-package-assets.mjs`, which compares the package file report with the UI entry and styles in `openclaw.plugin.json`. Plugin build and validation invoke the lockfile-pinned local OpenClaw CLI through `scripts/run-openclaw.mjs`, using a temporary HOME, state directory and config path so unrelated global plugins cannot affect the project contract; host-version override variables are not propagated.

The host `openclaw plugins build` remains the owner of generated hashed UI paths and plugin metadata. No parallel hash/path generator is introduced.

## Consequences

- UI assets are built once per explicit workflow validation gate and checked again at the package boundary; npm's publish lifecycle repeats validation immediately before publish.
- Missing or stale hashed assets fail the host validator; missing package inclusion fails the pack assertion.
- Package reports support both npm 11 arrays and npm 12 package-name-keyed objects; the checker selects this package by name before inspecting its files.
- The pack checker is tested with complete and deliberately incomplete file reports.
- Local authoring commands cannot silently resolve a different global OpenClaw binary or load plugins from the developer's active state directory.
- `npm pack` still previews package contents and does not publish or mutate the release registry.
