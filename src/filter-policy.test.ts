import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import { describe, expect, it } from "vitest";
import { evaluateModelFilter } from "./filter-policy.js";
import { analyzeModelFilter } from "./settings-view.js";
import { selectFetchedModels, type ModelDefinitionLike } from "./model-fetch.js";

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

  it("keeps only one canonical RegExp implementation in the domain module", () => {
    for (const file of ["model-fetch.ts", "settings-view.ts"]) {
      const source = readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), "utf8");
      const ast = parse(source, { sourceType: "module", plugins: ["typescript"] });
      let importsCanonicalPolicy = false;
      let constructsRegExp = false;
      const visit = (node: unknown): void => {
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        if (node === null || typeof node !== "object") return;

        const value = node as Record<string, unknown>;
        if (value.type === "ImportDeclaration" && value.source && typeof value.source === "object") {
          const sourceNode = value.source as Record<string, unknown>;
          const specifiers = Array.isArray(value.specifiers) ? value.specifiers : [];
          importsCanonicalPolicy ||=
            sourceNode.value === "./filter-policy.js" &&
            specifiers.some((specifier) => {
              if (specifier === null || typeof specifier !== "object") return false;
              const imported = (specifier as Record<string, unknown>).imported;
              return imported !== null && typeof imported === "object" &&
                (imported as Record<string, unknown>).name === "evaluateModelFilter";
            });
        }
        if (value.type === "NewExpression") {
          const callee = value.callee;
          constructsRegExp ||= callee !== null && typeof callee === "object" &&
            (callee as Record<string, unknown>).type === "Identifier" &&
            (callee as Record<string, unknown>).name === "RegExp";
        }
        Object.values(value).forEach(visit);
      };
      visit(ast.program);

      expect(importsCanonicalPolicy, `${file} must use the canonical policy`).toBe(true);
      expect(constructsRegExp, `${file} must not construct regex policies`).toBe(false);
    }
  });
});
