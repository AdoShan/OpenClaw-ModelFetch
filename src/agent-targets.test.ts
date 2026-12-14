import { describe, expect, it } from "vitest";
import { normalizeTargetAgentIds } from "./agent-targets.js";

describe("Agent target normalization", () => {
  it("filters malformed values, trims IDs, deduplicates, and preserves first-seen order", () => {
    const configured = [" worker ", null, "main", "worker", "  ", 42, " main "];
    expect(normalizeTargetAgentIds(configured)).toEqual(["worker", "main"]);
  });

  it("returns an empty list for unsupported inputs", () => {
    expect(normalizeTargetAgentIds(undefined)).toEqual([]);
    expect(normalizeTargetAgentIds({ main: true })).toEqual([]);
  });
});
