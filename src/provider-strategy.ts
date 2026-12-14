import { normalizeTargetAgentIds } from "./agent-targets.js";
import type { ModelFetchConfig, ModelFilterConfig } from "./schemas.js";

type RuntimeConfig = {
  plugins?: {
    entries?: Record<string, { config?: unknown } | undefined>;
  };
};

export type ProviderStrategy = {
  filter: ModelFilterConfig;
  targetAgents: string[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseProviderFilter(value: unknown): ModelFilterConfig {
  if (!isRecord(value) || !isRecord(value.filter)) return {};
  const filter = value.filter;
  const manualIds = Array.isArray(filter.manualIds)
    ? filter.manualIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : undefined;

  return {
    includeRegex: typeof filter.includeRegex === "string" ? filter.includeRegex : undefined,
    excludeRegex: typeof filter.excludeRegex === "string" ? filter.excludeRegex : undefined,
    manualIds,
    replace: typeof filter.replace === "boolean" ? filter.replace : undefined,
  };
}

/** Resolve both saved settings from one authoritative config source. */
export function resolveProviderStrategy(
  providerId: string,
  runtimeConfig: unknown,
  factoryConfig: ModelFetchConfig | undefined,
): ProviderStrategy {
  const runtimeEntry = (runtimeConfig as RuntimeConfig | undefined)?.plugins?.entries?.["model-fetch"];
  const runtimePluginConfig = isRecord(runtimeEntry) ? runtimeEntry.config : undefined;
  const source =
    isRecord(runtimePluginConfig) && isRecord(runtimePluginConfig.providers)
      ? runtimePluginConfig.providers
      : factoryConfig?.providers;
  const provider = isRecord(source) ? source[providerId] : undefined;
  return {
    filter: parseProviderFilter(provider),
    targetAgents: isRecord(provider) ? normalizeTargetAgentIds(provider.targetAgents) : [],
  };
}
