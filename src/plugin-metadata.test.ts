import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageMetadata = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { version: string };
const pluginManifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../openclaw.plugin.json", import.meta.url)), "utf8"),
) as { version: string };

describe("plugin release metadata", () => {
  it("keeps the host manifest version aligned with the npm release source", () => {
    expect(pluginManifest.version).toBe(packageMetadata.version);
  });
});
