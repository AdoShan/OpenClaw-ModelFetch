import { describe, expect, it } from "vitest";
import {
  listAuthoredAgentEntries,
  listConfiguredAgentEntries,
} from "./agent-config.js";

function withRuntimeAgentListProjection<T extends { agents: object }>(
  config: T,
  entries: unknown[],
): T {
  Object.defineProperty(config.agents, "list", {
    configurable: true,
    enumerable: false,
    value: entries,
    writable: false,
  });
  return config;
}

describe("configured Agent projection", () => {
  it("returns the original draft objects for in-place configuration writes", () => {
    const authored = { models: {} };
    expect(listConfiguredAgentEntries({ agents: { entries: { main: authored } } })[0].entry)
      .toBe(authored);
  });

  it("reads the deprecated non-enumerable runtime projection without treating it as authored", () => {
    const runtimeEntry = { id: "main", modelPolicy: { allow: ["proxy/model"] } };
    const runtimeConfig = withRuntimeAgentListProjection(
      { agents: { entries: {} } },
      [runtimeEntry],
    );

    expect(listConfiguredAgentEntries(runtimeConfig)).toEqual([
      { id: "main", entry: runtimeEntry },
    ]);
    expect(listAuthoredAgentEntries(runtimeConfig)).toEqual([]);
    expect(Object.keys(runtimeConfig.agents)).toEqual(["entries"]);
    expect(structuredClone(runtimeConfig).agents).toEqual({ entries: {} });
  });

  it("prefers authored entries and never mixes the runtime projection into draft writes", () => {
    const authored = { models: {} };
    const runtimeEntry = { id: "legacy", models: {} };
    const runtimeConfig = withRuntimeAgentListProjection(
      { agents: { entries: { main: authored } } },
      [runtimeEntry],
    );

    expect(listConfiguredAgentEntries(runtimeConfig)).toEqual([
      { id: "main", entry: authored },
    ]);
    expect(listAuthoredAgentEntries(runtimeConfig)).toEqual([
      { id: "main", entry: authored },
    ]);
  });

  it("prefers valid authored entries and returns them in stable ID order", () => {
    const main = { modelPolicy: { allow: ["proxy/model"] } };
    const worker = { models: { "proxy/model": {} } };

    expect(listConfiguredAgentEntries({
      agents: {
        entries: { worker, main, ignored: null },
        list: [{ id: "legacy" }],
      },
    })).toEqual([
      { id: "main", entry: main },
      { id: "worker", entry: worker },
    ]);
  });

  it("falls back to the runtime list when there are no authored entries", () => {
    const main = { modelPolicy: { allow: ["proxy/old-model"] } };

    expect(listConfiguredAgentEntries(withRuntimeAgentListProjection(
      { agents: { entries: {} } },
      [{ id: " main ", ...main }],
    ))).toEqual([{ id: "main", entry: { id: " main ", ...main } }]);
  });

  it("ignores malformed IDs and non-record runtime entries", () => {
    const config = withRuntimeAgentListProjection(
      { agents: { entries: { " ": {}, malformed: undefined } } },
      [null, { id: "  " }, { id: "worker" }],
    );
    expect(listConfiguredAgentEntries(config)).toEqual([
      { id: "worker", entry: { id: "worker" } },
    ]);
    expect(listAuthoredAgentEntries(config)).toEqual([]);
  });
});
