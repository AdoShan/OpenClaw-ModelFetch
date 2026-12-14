import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Value } from "typebox/value";
import { modelFetchConfigSchema } from "./schemas.js";

const packageMetadata = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { version: string };
const pluginManifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../openclaw.plugin.json", import.meta.url)), "utf8"),
) as { version: string; configSchema: unknown };

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}

describe("plugin release metadata", () => {
  it("keeps the host manifest version aligned with the npm release source", () => {
    expect(pluginManifest.version).toBe(packageMetadata.version);
  });

  it("keeps discovery-time config validation aligned with the runtime schema", () => {
    const manifestSample = {
      providers: {
        openrouter: {
          filter: {
            includeRegex: "^openai/",
            excludeRegex: "embed",
            manualIds: ["openai/gpt-4o"],
            replace: true,
          },
          targetAgents: ["main"],
        },
      },
    };
    const invalidSchema = { ...manifestSample, providers: { openrouter: { unknown: true } } };

    expect(Value.Check(pluginManifest.configSchema as never, manifestSample)).toBe(true);
    expect(Value.Check(pluginManifest.configSchema as never, invalidSchema)).toBe(false);
    expect(canonicalize(pluginManifest.configSchema)).toEqual(
      canonicalize(modelFetchConfigSchema),
    );
  });
});
