import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Value } from "typebox/value";
import { modelFetchConfigSchema } from "./schemas.js";

const packageMetadata = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { name: string; version: string };
const pluginManifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../openclaw.plugin.json", import.meta.url)), "utf8"),
) as {
  version: string;
  configSchema: unknown;
  controlUi: { entry: string; styles: string[] };
};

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

  it("uses one isolated build-and-validation command at package and CI boundaries", () => {
    const packageJson = JSON.parse(
      readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
    ) as { scripts: Record<string, string> };
    const openClawRunner = readFileSync(
      fileURLToPath(new URL("../scripts/run-openclaw.mjs", import.meta.url)),
      "utf8",
    );
    const ciWorkflow = readFileSync(
      fileURLToPath(new URL("../.github/workflows/ci.yml", import.meta.url)),
      "utf8",
    );
    const publishWorkflow = readFileSync(
      fileURLToPath(new URL("../.github/workflows/publish.yml", import.meta.url)),
      "utf8",
    );

    expect(packageJson.scripts["plugin:validate"]).toContain("npm run plugin:build");
    expect(packageJson.scripts["plugin:build"]).toContain(
      "node scripts/run-openclaw.mjs build",
    );
    expect(packageJson.scripts["plugin:validate"]).toContain(
      "node scripts/run-openclaw.mjs validate",
    );
    expect(openClawRunner).toContain("node_modules', '.bin', 'openclaw'");
    expect(openClawRunner).toContain("OPENCLAW_STATE_DIR");
    expect(openClawRunner).toContain("OPENCLAW_CONFIG_PATH");
    expect(openClawRunner).toContain("mkdtempSync");
    expect(openClawRunner).toContain(
      "delete inheritedEnv.OPENCLAW_COMPATIBILITY_HOST_VERSION",
    );
    expect(openClawRunner).toContain("delete inheritedEnv.OPENCLAW_PROFILE");
    expect(openClawRunner).toContain("...inheritedEnv");
    expect(packageJson.scripts.prepublishOnly).toBe("npm run plugin:validate");
    for (const workflow of [ciWorkflow, publishWorkflow]) {
      expect(workflow.match(/run: npm run plugin:validate/g)).toHaveLength(1);
      expect(workflow).not.toContain("run: npm run plugin:build");
      expect(workflow).toContain(
        "npm pack --dry-run --json | node scripts/assert-package-assets.mjs",
      );
    }
  });

  it.each(["array", "keyed"])("checks declared UI assets in %s npm reports", (format) => {
    const scriptPath = fileURLToPath(
      new URL("../scripts/assert-package-assets.mjs", import.meta.url),
    );
    const declaredAssets = [pluginManifest.controlUi.entry, ...pluginManifest.controlUi.styles];
    const runCheck = (files: string[]) => spawnSync(
      process.execPath,
      [scriptPath],
      {
        encoding: "utf8",
        input: JSON.stringify(format === "array"
          ? [{ name: packageMetadata.name, files: files.map((path) => ({ path })) }]
          : { [packageMetadata.name]: { files: files.map((path) => ({ path })) } }),
      },
    );

    expect(runCheck(declaredAssets).status).toBe(0);
    const missing = runCheck(declaredAssets.slice(1));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(declaredAssets[0]);
  });

  it.each(["array", "keyed"])("rejects %s reports for another package", (format) => {
    const scriptPath = fileURLToPath(
      new URL("../scripts/assert-package-assets.mjs", import.meta.url),
    );
    const files = [pluginManifest.controlUi.entry, ...pluginManifest.controlUi.styles]
      .map((path) => ({ path }));
    const result = spawnSync(process.execPath, [scriptPath], {
      encoding: "utf8",
      input: JSON.stringify(format === "array"
        ? [{ name: "another-package", files }]
        : { "another-package": { files } }),
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Package is missing manifest Control UI assets");
  });
});
