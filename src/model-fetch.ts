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

export type ModelDefinitionLike = {
  id: string;
  name: string;
  reasoning: boolean;
  input: ("text" | "image")[];
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
  contextWindow?: number;
  maxTokens: number;
  [key: string]: unknown;
};

export type ProviderLike = {
  name?: string;
  baseUrl: string;
  api?: string;
  request?: {
    allowPrivateNetwork?: boolean;
  };
  models?: ModelDefinitionLike[];
};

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function createDefaultModel(id: string, name?: string): ModelDefinitionLike {
  return {
    id,
    name: name?.trim() || id,
    reasoning: false,
    input: ["text"],
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    },
    contextWindow: 128_000,
    maxTokens: 8_192,
  };
}

export type ModelMergeResult = {
  models: ModelDefinitionLike[];
  added: number;
  unchanged: number;
  removed: number;
  selectedIds: string[];
};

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

  const keepExisting = (model: ModelDefinitionLike): boolean => {
    if (!filter.replace) return true;
    return selectedById.has(model.id) || manualIds.has(model.id);
  };

  for (const model of existing) {
    if (!keepExisting(model)) continue;
    next.push(model);
  }

  let added = 0;
  for (const model of selected) {
    if (existingById.has(model.id)) continue;
    next.push(model);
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
    unchanged,
    removed,
    selectedIds,
  };
}

function asOptionalRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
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

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

function readNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function readString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function readStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
    : [];
}

function readContextWindow(row: Record<string, unknown>): number | undefined {
  const direct =
    readNumber(row.context_window) ??
    readNumber(row.contextWindow) ??
    readNumber(row.context_length) ??
    readNumber(row.contextLength) ??
    readNumber(row.max_context_length) ??
    readNumber(row.maxContextLength) ??
    readNumber(row.max_model_len) ??
    readNumber(row.context_size);
  if (direct !== undefined) return direct;
  if (isRecord(row.top_provider)) return readNumber(row.top_provider.context_length);
  if (isRecord(row.details)) return readNumber(row.details.context_length);
  return undefined;
}

function readMaxTokens(row: Record<string, unknown>): number | undefined {
  const direct =
    readNumber(row.max_completion_tokens) ??
    readNumber(row.max_output_tokens) ??
    readNumber(row.maxTokens) ??
    readNumber(row.max_tokens);
  if (direct !== undefined) return direct;
  if (isRecord(row.top_provider)) {
    return readNumber(row.top_provider.max_completion_tokens);
  }
  return undefined;
}

function readInputModalities(row: Record<string, unknown>): ("text" | "image")[] {
  const architecture = asOptionalRecord(row.architecture);
  const modalities = asOptionalRecord(row.modalities);
  const values = new Set<string>([
    ...readStringList(row.input),
    ...readStringList(architecture?.input_modalities),
    ...readStringList(architecture?.inputModalities),
    ...readStringList(modalities?.input),
  ]);
  const capabilities = readStringList(row.capabilities);
  const input: ("text" | "image")[] = ["text"];
  if (
    row.supports_vision === true ||
    values.has("image") ||
    values.has("vision") ||
    capabilities.includes("vision") ||
    capabilities.includes("image")
  ) {
    input.push("image");
  }
  return input;
}

function readReasoningSupport(row: Record<string, unknown>): boolean {
  if (typeof row.reasoning === "boolean") return row.reasoning;
  const supported = readStringList(row.supported_parameters);
  const capabilities = readStringList(row.capabilities);
  return (
    supported.includes("reasoning") ||
    supported.includes("include_reasoning") ||
    capabilities.includes("reasoning") ||
    capabilities.includes("thinking")
  );
}

function readCostFields(
  pricing: Record<string, unknown>,
  scale: number,
): ModelDefinitionLike["cost"] | undefined {
  const input =
    readNonNegativeNumber(pricing.input) ??
    readNonNegativeNumber(pricing.prompt);
  const output =
    readNonNegativeNumber(pricing.output) ??
    readNonNegativeNumber(pricing.completion);
  const cacheRead =
    readNonNegativeNumber(pricing.cacheRead) ??
    readNonNegativeNumber(pricing.cache_read) ??
    readNonNegativeNumber(pricing.input_cache_read);
  const cacheWrite =
    readNonNegativeNumber(pricing.cacheWrite) ??
    readNonNegativeNumber(pricing.cache_write) ??
    readNonNegativeNumber(pricing.input_cache_write);
  if (
    input === undefined &&
    output === undefined &&
    cacheRead === undefined &&
    cacheWrite === undefined
  ) {
    return undefined;
  }
  return {
    input: (input ?? 0) * scale,
    output: (output ?? 0) * scale,
    cacheRead: (cacheRead ?? 0) * scale,
    cacheWrite: (cacheWrite ?? 0) * scale,
  };
}

function readCost(row: Record<string, unknown>): ModelDefinitionLike["cost"] | undefined {
  // OpenClaw model costs are USD per million tokens. OpenRouter-shaped model
  // feeds publish per-token rates under `pricing`; `cost` is already normalized.
  const normalized = asOptionalRecord(row.cost);
  if (normalized) return readCostFields(normalized, 1);
  const pricing = asOptionalRecord(row.pricing);
  return pricing ? readCostFields(pricing, 1_000_000) : undefined;
}

export function mapFetchedRows(
  providerId: string,
  provider: ProviderLike,
  rows: unknown[],
): ModelDefinitionLike[] {
  const models: ModelDefinitionLike[] = [];
  const seen = new Set<string>();
  const isOllama = provider.api === "ollama";

  for (const row of rows) {
    if (!isRecord(row)) continue;
    const rawId = isOllama
      ? (readString(row.name) ?? readString(row.model) ?? row.id)
      : (readString(row.id) ?? readString(row.model) ?? readString(row.name));
    if (typeof rawId !== "string" || !rawId.trim()) continue;
    const id = rawId.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    const displayName =
      readString(row.display_name) ??
      readString(row.displayName) ??
      (!isOllama && readString(row.name) !== id ? readString(row.name) : undefined);
    const model = createDefaultModel(
      id,
      displayName,
    );
    const contextWindow = readContextWindow(row);
    if (contextWindow !== undefined) model.contextWindow = contextWindow;
    const maxTokens = readMaxTokens(row);
    if (maxTokens !== undefined) model.maxTokens = maxTokens;
    model.reasoning = readReasoningSupport(row);
    model.input = readInputModalities(row);
    const cost = readCost(row);
    if (cost) model.cost = cost;
    models.push(model);
  }

  return models;
}

type ExtractedModelPage = {
  rows: unknown[];
  nextCursor?: string;
};

function extractModelPage(body: unknown, provider: ProviderLike): ExtractedModelPage {
  if (Array.isArray(body)) return { rows: body };
  if (!isRecord(body)) {
    throw new Error("Model list response was not a JSON object or array.");
  }

  const rows =
    provider.api === "ollama" && Array.isArray(body.models)
      ? body.models
      : Array.isArray(body.data)
        ? body.data
        : Array.isArray(body.models)
          ? body.models
          : Array.isArray(body.results)
            ? body.results
            : undefined;
  if (!rows) {
    throw new Error(
      "Model list response did not contain a supported models array (data, models, or results).",
    );
  }

  if (provider.api === "ollama" || body.has_more !== true) {
    return { rows };
  }

  const pageRows = rows.filter(isRecord);
  const lastRow = pageRows.at(-1);
  const nextCursor =
    readString(body.last_id) ??
    readString(body.next_cursor) ??
    readString(body.nextCursor) ??
    (lastRow
      ? (readString(lastRow.id) ?? readString(lastRow.name) ?? readString(lastRow.model))
      : undefined);
  if (nextCursor === undefined) {
    throw new Error("Model list response reported more pages but did not include a cursor.");
  }
  return { rows, nextCursor };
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
      const extracted = extractModelPage(body, provider);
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
