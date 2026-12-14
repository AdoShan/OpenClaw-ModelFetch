import { describe, expect, it } from "vitest";
import { evaluateModelFilter } from "./filter-policy.js";
import { analyzeModelFilter } from "./settings-view.js";
import { selectFetchedModels } from "./model-fetch.js";
import type { ModelDefinitionLike } from "./model-catalog.js";

function model(id: string): ModelDefinitionLike {
  return {
    id,
    name: id,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    maxTokens: 8_192,
  };
}

describe("canonical model filter policy", () => {
  it("keeps every valid model when there is no regex or manual-only restriction", () => {
    const models = [model("first"), model("second")];
    expect(evaluateModelFilter(models, {}).selected).toEqual(models);
  });

  it("keeps UI and Agent selection aligned for regexes and manual overrides", () => {
    const models = [
      model("openai/gpt-4o"),
      model("openai/text-embedding"),
      model("anthropic/claude"),
      model("manual/model"),
    ];
    const filter = {
      includeRegex: "^(openai|anthropic)/",
      excludeRegex: "embed",
      manualIds: ["manual/model"],
    };
    const expected = ["openai/gpt-4o", "anthropic/claude", "manual/model"];

    expect(selectFetchedModels(models, filter).map(({ id }) => id)).toEqual(expected);
    expect([...analyzeModelFilter(models, filter).selected]).toEqual(expected);
  });

  it("returns field-specific validation without selecting partial results", () => {
    const result = evaluateModelFilter([model("visible")], { excludeRegex: "(" });

    expect(result).toMatchObject({
      selected: [],
      error: { field: "excludeRegex" },
    });
    expect(() => selectFetchedModels([model("visible")], { excludeRegex: "(" })).toThrow(
      /Invalid excludeRegex regex/,
    );
  });
});
