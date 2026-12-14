import { describe, expect, it } from "vitest";
import { listConfiguredAgentEntries } from "./agent-config.js";

describe("configured Agent projection", () => {
  it("returns the original draft objects for in-place configuration writes", () => {
    const authored = { models: {} };
    const legacy = { id: "main", models: {} };
    expect(listConfiguredAgentEntries({ agents: { entries: { main: authored } } })[0].entry)
      .toBe(authored);
    expect(listConfiguredAgentEntries({ agents: { list: [legacy] } })[0].entry).toBe(legacy);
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

  it("falls back to the runtime list when there are no valid authored entries", () => {
    const main = { modelPolicy: { allow: ["proxy/old-model"] } };

    expect(listConfiguredAgentEntries({
      agents: {
        entries: {},
        list: [{ id: " main ", ...main }],
      },
    })).toEqual([{ id: "main", entry: { id: " main ", ...main } }]);
  });

  it("ignores malformed IDs and non-record list entries", () => {
    expect(listConfiguredAgentEntries({
      agents: {
        entries: { " ": {}, malformed: undefined },
        list: [null, { id: "  " }, { id: "worker" }],
      },
    })).toEqual([{ id: "worker", entry: { id: "worker" } }]);
  });
});
