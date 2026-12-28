import {
  fetchWithSsrFGuard,
  ssrfPolicyFromAllowPrivateNetwork,
} from "openclaw/plugin-sdk/ssrf-runtime";
import { readResponseWithLimit } from "openclaw/plugin-sdk/media-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/core";
import {
  listAuthoredAgentEntries,
  type AgentConfigEntryLike,
} from "./agent-config.js";
import { normalizeTargetAgentIds } from "./agent-targets.js";
import { evaluateModelFilter } from "./filter-policy.js";
import {
  extractModelCatalogPage,
  mapFetchedRows,
  MODEL_COST_FIELDS,
  type ModelCostField,
  type ModelDefinitionLike,
  type ProviderLike,
} from "./model-catalog.js";
import { toModelRef } from "./model-references.js";
import { resolveProviderStrategy } from "./provider-strategy.js";
import {
  modelFetchConfigSchema,
  modelFetchFilterSchema,
  modelFetchParameters,
  modelFetchResultSchema,
  type ModelFetchConfig,
  type ModelFetchParams,
  type ModelFetchToolResult,
  type ModelFilterConfig,
} from "./schemas.js";

export const MODEL_FETCH_TOOL_NAME = "model_fetch";
const RESPONSE_LIMIT_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_MODEL_PAGES = 100;

export {
  modelFetchConfigSchema,
  modelFetchFilterSchema,
  modelFetchParameters,
  modelFetchResultSchema,
};
export type { ModelFetchConfig, ModelFetchParams, ModelFetchToolResult, ModelFilterConfig };
export type { ModelDefinitionLike, ProviderLike } from "./model-catalog.js";
export { createDefaultModel, mapFetchedRows } from "./model-catalog.js";

type ConfigLike = {
  agents?: {
    defaults?: {
      models?: Record<string, Record<string, unknown> | undefined>;
      modelPolicy?: {
        allow?: unknown;
      };
    };
    entries?: Record<string, AgentConfigEntryLike | undefined>;
  };
  models?: {
    providers?: Record<string, ProviderLike | undefined>;
  };
};

export type AllowlistSyncResult = {
  defaultsUpdated: boolean;
  syncedAgents: string[];
};

export type AgentModelSyncResult = {
  syncedAgents: string[];
};

type GuardedFetchOptions = Parameters<typeof fetchWithSsrFGuard>[0];
type GuardedFetchResult = Awaited<ReturnType<typeof fetchWithSsrFGuard>>;

function normalizeAllowList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const ref = item.trim();
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    normalized.push(ref);
  }
  return normalized;
}

function hasProviderScopedRule(allow: readonly string[], providerId: string): boolean {
  const prefix = `${providerId}/`;
  const wildcard = `${providerId}/*`;
  return allow.some((ref) => ref === wildcard || ref.startsWith(prefix));
}

function reconcileModelRefs(
  allowValue: unknown,
  providerId: string,
  modelRefs: readonly string[],
): { changed: boolean; next?: string[] } {
  if (!Array.isArray(allowValue) || allowValue.length === 0) {
    return { changed: false };
  }

  const selectedRefs = new Set(modelRefs);
  const providerPrefix = `${providerId}/`;
  const next: string[] = [];
  const existing = new Set<string>();
  let changed = false;

  for (const item of allowValue) {
    if (typeof item !== "string") {
      changed = true;
      continue;
    }
    const ref = item.trim();
    if (!ref || existing.has(ref)) {
      changed = true;
      continue;
    }
    existing.add(ref);
    if (
      ref.startsWith(providerPrefix) &&
      !ref.includes("*") &&
      !selectedRefs.has(ref)
    ) {
      changed = true;
      continue;
    }
    next.push(ref);
  }

  for (const ref of modelRefs) {
    if (existing.has(ref)) continue;
    existing.add(ref);
    next.push(ref);
    changed = true;
  }

  return changed ? { changed: true, next } : { changed: false };
}

export function syncConfiguredModelPolicyAllow(
  draft: unknown,
  providerId: string,
  models: ModelDefinitionLike[],
  options: {
    targetAgents?: readonly string[];
  } = {},
): AllowlistSyncResult {
  const cfg = draft as ConfigLike;
  const modelRefs = models.map((model) => toModelRef(providerId, model.id));

  const defaultsResult = reconcileModelRefs(
    cfg.agents?.defaults?.modelPolicy?.allow,
    providerId,
    modelRefs,
  );
  let defaultsUpdated = false;
  if (defaultsResult.changed) {
    cfg.agents ??= {};
    cfg.agents.defaults ??= {};
    cfg.agents.defaults.modelPolicy ??= {};
    cfg.agents.defaults.modelPolicy.allow = defaultsResult.next;
    defaultsUpdated = true;
  }

  const selectedAgents = normalizeTargetAgentIds(options.targetAgents);
  const forcedAgentSet = selectedAgents.length > 0 ? new Set(selectedAgents) : null;
  const syncedAgents: string[] = [];
  for (const { id: agentId, entry } of listAuthoredAgentEntries(cfg)) {
    if (!entry?.modelPolicy) continue;
    const normalized = normalizeAllowList(entry.modelPolicy.allow);
    const shouldSync =
      forcedAgentSet?.has(agentId) === true ||
      hasProviderScopedRule(normalized, providerId);
    if (!shouldSync) continue;

    const result = reconcileModelRefs(entry.modelPolicy.allow, providerId, modelRefs);
    const selectedWithAllowlist =
      forcedAgentSet?.has(agentId) === true && normalized.length > 0;
    if (result.changed) {
      entry.modelPolicy = {
        ...entry.modelPolicy,
        allow: result.next,
      };
    }
    if (result.changed || selectedWithAllowlist) {
      syncedAgents.push(agentId);
    }
  }

  return { defaultsUpdated, syncedAgents };
}

export function syncAgentModelEntries(
  draft: unknown,
  providerId: string,
  models: ModelDefinitionLike[],
  options: {
    targetAgents?: readonly string[];
  } = {},
): AgentModelSyncResult {
  const cfg = draft as ConfigLike;
  const modelRefs = models.map((model) => toModelRef(providerId, model.id));

  const selectedAgents = normalizeTargetAgentIds(options.targetAgents);
  if (selectedAgents.length === 0) return { syncedAgents: [] };

  const agentEntries = new Map(
    listAuthoredAgentEntries(cfg).map(({ id, entry }) => [id, entry]),
  );
  const syncedAgents: string[] = [];
  for (const agentId of selectedAgents) {
    const entry = agentEntries.get(agentId);
    if (!entry) continue;
    const selectedRefs = new Set(modelRefs);
    const providerPrefix = `${providerId}/`;
    const modelsConfig = { ...(entry.models ?? {}) };
    let changed = false;

    for (const ref of Object.keys(modelsConfig)) {
      if (!ref.startsWith(providerPrefix) || selectedRefs.has(ref)) continue;
      delete modelsConfig[ref];
      changed = true;
    }

    for (const ref of modelRefs) {
      if (modelsConfig[ref]) continue;
      modelsConfig[ref] = {};
      changed = true;
    }
    if (!changed) continue;
    entry.models = modelsConfig;
    syncedAgents.push(agentId);
  }

  return { syncedAgents };
}

export function selectFetchedModels(
  models: ModelDefinitionLike[],
  filter: ModelFilterConfig,
): ModelDefinitionLike[] {
  const evaluation = evaluateModelFilter(models, filter);
  if (evaluation.error) {
    const pattern = filter[evaluation.error.field];
    throw new Error(
      `Invalid ${evaluation.error.field} regex "${pattern}": ${evaluation.error.message}`,
    );
  }
  return evaluation.selected;
}

export function resolveEffectiveFilter(
  persisted: ModelFilterConfig,
  temporary: ModelFetchParams,
): ModelFilterConfig {
  return {
    includeRegex: temporary.includeRegex ?? persisted.includeRegex,
    excludeRegex: temporary.excludeRegex ?? persisted.excludeRegex,
    manualIds: temporary.manualIds ?? persisted.manualIds,
    // Default to replacement mode. Persisted legacy `replace: false` should not disable
    // replacement unless the current tool call explicitly asks for additive mode.
    replace: temporary.replace ?? true,
  };
}

export type ModelMergeResult = {
  models: ModelDefinitionLike[];
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  selectedIds: string[];
};

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
  }
  if (
    typeof left === "object" && left !== null &&
    typeof right === "object" && right !== null
  ) {
    const leftEntries = Object.entries(left);
    const rightRecord = right as Record<string, unknown>;
    return leftEntries.length === Object.keys(rightRecord).length && leftEntries.every(
      ([key, value]) => Object.prototype.hasOwnProperty.call(rightRecord, key) && sameValue(value, rightRecord[key]),
    );
  }
  return false;
}

function mergeFetchedSpec(
  existing: ModelDefinitionLike,
  fetched: ModelDefinitionLike,
): { model: ModelDefinitionLike; updated: boolean } {
  const model = { ...existing };
  let updated = false;
  for (const field of fetched.specFields ?? []) {
    if (field === "cost") {
      const costFields: readonly ModelCostField[] = fetched.specCostFields ?? MODEL_COST_FIELDS;
      const cost = { ...existing.cost };
      for (const costField of costFields) {
        if (!Object.is(existing.cost?.[costField], fetched.cost[costField])) updated = true;
        cost[costField] = fetched.cost[costField];
      }
      model.cost = cost;
      continue;
    }
    if (!sameValue(existing[field], fetched[field])) updated = true;
    (model as Record<string, unknown>)[field] = fetched[field];
  }
  delete model.specFields;
  delete model.specCostFields;
  return { model, updated };
}

function persistableModel(model: ModelDefinitionLike): ModelDefinitionLike {
  const copy = { ...model };
  delete copy.specFields;
  delete copy.specCostFields;
  return copy;
}

export function mergeModels({
  existing,
  selected,
  filter,
}: {
  existing: ModelDefinitionLike[];
  selected: ModelDefinitionLike[];
  filter: ModelFilterConfig;
}): ModelMergeResult {
  const selectedById = new Map(selected.map((model) => [model.id, model]));
  const manualIds = new Set((filter.manualIds ?? []).map((id) => id.trim()).filter(Boolean));
  const existingById = new Map(existing.map((model) => [model.id, model]));
  const next: ModelDefinitionLike[] = [];
  const updatedIds = new Set<string>();

  const keepExisting = (model: ModelDefinitionLike): boolean => {
    if (!filter.replace) return true;
    return selectedById.has(model.id) || manualIds.has(model.id);
  };

  for (const model of existing) {
    if (!keepExisting(model)) continue;
    const fetched = selectedById.get(model.id);
    if (!fetched) {
      next.push(persistableModel(model));
      continue;
    }
    const merged = mergeFetchedSpec(model, fetched);
    next.push(merged.model);
    if (merged.updated) updatedIds.add(model.id);
  }

  let added = 0;
  for (const model of selected) {
    if (existingById.has(model.id)) continue;
    next.push(persistableModel(model));
    added += 1;
  }

  const selectedIds = [
    ...new Set([
      ...selected.map((model) => model.id),
      ...[...manualIds].filter((id) => existingById.has(id)),
    ]),
  ];
  const unchanged = selected.filter((model) => existingById.has(model.id)).length;
  const removed = existing.length - next.filter((model) => existingById.has(model.id)).length;

  return {
    models: next,
    added,
    updated: updatedIds.size,
    unchanged: unchanged - updatedIds.size,
    removed,
    selectedIds,
  };
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function joinUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path}`;
}

function withQueryParam(url: string, name: string, value: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set(name, value);
  return parsed.toString();
}

export function buildModelsEndpoint(providerId: string, provider: ProviderLike): string {
  const api = provider.api;
  const base = normalizeBaseUrl(provider.baseUrl);

  if (api === "ollama") {
    const ollamaBase = base.replace(/\/v1$/i, "");
    return joinUrl(ollamaBase.endsWith("/api") ? ollamaBase : `${ollamaBase}/api`, "/tags");
  }

  if (api === "anthropic-messages") {
    return joinUrl(/\/v1$/i.test(base) ? base : `${base}/v1`, "/models");
  }

  return joinUrl(base.replace(/\/models$/i, ""), "/models");
}

type GuardedFetch = (params: GuardedFetchOptions) => Promise<GuardedFetchResult>;

export async function fetchProviderModels({
  providerId,
  provider,
  apiKey,
  signal,
  guardedFetch = fetchWithSsrFGuard,
}: {
  providerId: string;
  provider: ProviderLike;
  apiKey?: string;
  signal?: AbortSignal;
  guardedFetch?: GuardedFetch;
}): Promise<ModelDefinitionLike[]> {
  let endpoint = buildModelsEndpoint(providerId, provider);
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (apiKey) {
    if (provider.api === "anthropic-messages") headers["x-api-key"] = apiKey;
    else headers.Authorization = `Bearer ${apiKey}`;
  }
  if (provider.api === "anthropic-messages") headers["anthropic-version"] = "2023-06-01";

  const rows: unknown[] = [];
  const seenCursors = new Set<string>();
  for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
    const guarded = await guardedFetch({
      url: endpoint,
      init: { method: "GET", headers },
      timeoutMs: REQUEST_TIMEOUT_MS,
      signal,
      policy: ssrfPolicyFromAllowPrivateNetwork(provider.request?.allowPrivateNetwork === true),
      auditContext: "model-fetch.models",
    });

    try {
      if (!guarded.response.ok) {
        const buffer = await readResponseWithLimit(guarded.response, 4096, { signal });
        const snippet = buffer.toString("utf8").slice(0, 500);
        throw new Error(
          `Model list request failed with HTTP ${guarded.response.status}: ${snippet}`,
        );
      }
      const buffer = await readResponseWithLimit(guarded.response, RESPONSE_LIMIT_BYTES, {
        signal,
      });
      let body: unknown;
      try {
        body = JSON.parse(buffer.toString("utf8"));
      } catch {
        throw new Error("Model list response was not valid JSON.");
      }
      const extracted = extractModelCatalogPage(body, provider);
      rows.push(...extracted.rows);
      if (extracted.nextCursor === undefined) {
        return mapFetchedRows(providerId, provider, rows);
      }
      if (seenCursors.has(extracted.nextCursor)) {
        throw new Error(
          `Model list pagination repeated cursor "${extracted.nextCursor}".`,
        );
      }
      seenCursors.add(extracted.nextCursor);
      endpoint = withQueryParam(endpoint, "after_id", extracted.nextCursor);
    } finally {
      await guarded.release();
    }
  }

  throw new Error(`Model list exceeded the ${MAX_MODEL_PAGES}-page safety limit.`);
}

export function getProvider(config: unknown, providerId: string): ProviderLike {
  const cfg = config as ConfigLike | undefined;
  const provider = cfg?.models?.providers?.[providerId];
  if (!provider) {
    throw new Error(
      `Provider "${providerId}" is not configured. Add it under models.providers before fetching models.`,
    );
  }
  if (typeof provider.baseUrl !== "string" || !provider.baseUrl.trim()) {
    throw new Error(`Provider "${providerId}" is missing a valid models.providers baseUrl.`);
  }
  return provider;
}

type MutableRuntimeApi = {
  runtime: {
    config: {
      current: () => unknown;
      mutateConfigFile: (params: {
        base?: "runtime" | "source";
        afterWrite: { mode: "auto" };
        mutate: (draft: unknown) => void;
      }) => Promise<{ path: string }>;
    };
    modelAuth?: {
      resolveApiKeyForProvider?: (params: {
        provider: string;
        cfg?: unknown;
      }) => Promise<{ apiKey?: string }>;
    };
  };
};

export async function resolveApiKey(
  api: OpenClawPluginApi,
  providerId: string,
  provider: ProviderLike,
  config: unknown,
): Promise<string | undefined> {
  if (provider.api === "ollama") return undefined;
  const runtime = (api as unknown as MutableRuntimeApi).runtime;
  const resolver = runtime.modelAuth?.resolveApiKeyForProvider;
  if (!resolver) return undefined;
  const auth = await resolver({ provider: providerId, cfg: config });
  return auth.apiKey;
}
