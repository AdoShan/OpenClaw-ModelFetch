import { readFileSync } from "node:fs";

const manifest = JSON.parse(
  readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"),
);
const packageMetadata = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const report = JSON.parse(readFileSync(0, "utf8"));
const packageReport = Array.isArray(report)
  ? report.find((entry) => entry.name === packageMetadata.name)
  : report?.[packageMetadata.name];
const packagedFiles = new Set(packageReport?.files?.map((file) => file.path) ?? []);
const declaredAssets = [manifest.controlUi?.entry, ...(manifest.controlUi?.styles ?? [])]
  .filter((file) => typeof file === "string");
const missingAssets = declaredAssets.filter((file) => !packagedFiles.has(file));

if (declaredAssets.length === 0 || missingAssets.length > 0) {
  console.error(
    missingAssets.length > 0
      ? `Package is missing manifest Control UI assets: ${missingAssets.join(", ")}`
      : "Plugin manifest does not declare Control UI assets.",
  );
  process.exitCode = 1;
} else {
  console.log(`Package includes all ${declaredAssets.length} manifest Control UI assets.`);
}
