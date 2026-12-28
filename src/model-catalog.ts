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
  specFields?: ModelSpecField[];
  specCostFields?: ModelCostField[];
  [key: string]: unknown;
};

export const MODEL_SPEC_FIELDS = [
  "name",
  "reasoning",
  "input",
  "cost",
  "contextWindow",
  "maxTokens",
] as const;

export type ModelSpecField = (typeof MODEL_SPEC_FIELDS)[number];

export const MODEL_COST_FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;

export type ModelCostField = (typeof MODEL_COST_FIELDS)[number];

export type ProviderLike = {
  name?: string;
  baseUrl: string;
  api?: string;
  request?: {
    allowPrivateNetwork?: boolean;
  };
  models?: ModelDefinitionLike[];
};

type ModelCatalogPage = {
  rows: unknown[];
  nextCursor?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOptionalRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

function readNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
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

export function createDefaultModel(id: string, name?: string): ModelDefinitionLike {
  return {
    id,
    name: name?.trim() || id,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 8_192,
  };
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
  if (isRecord(row.top_provider)) return readNumber(row.top_provider.max_completion_tokens);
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
): { cost: ModelDefinitionLike["cost"]; fields: ModelCostField[] } | undefined {
  const input = readNonNegativeNumber(pricing.input) ?? readNonNegativeNumber(pricing.prompt);
  const output = readNonNegativeNumber(pricing.output) ?? readNonNegativeNumber(pricing.completion);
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
    cost: {
      input: (input ?? 0) * scale,
      output: (output ?? 0) * scale,
      cacheRead: (cacheRead ?? 0) * scale,
      cacheWrite: (cacheWrite ?? 0) * scale,
    },
    fields: MODEL_COST_FIELDS.filter((field) => ({ input, output, cacheRead, cacheWrite })[field] !== undefined),
  };
}

function readCost(
  row: Record<string, unknown>,
): { cost: ModelDefinitionLike["cost"]; fields: ModelCostField[] } | undefined {
  // OpenClaw costs are USD per million tokens; OpenRouter pricing is per token.
  const normalized = asOptionalRecord(row.cost);
  if (normalized) return readCostFields(normalized, 1);
  const pricing = asOptionalRecord(row.pricing);
  return pricing ? readCostFields(pricing, 1_000_000) : undefined;
}

export function mapFetchedRows(
  _providerId: string,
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
    const model = createDefaultModel(id, displayName);
    const specFields: ModelSpecField[] = [];
    if (displayName !== undefined) specFields.push("name");
    const contextWindow = readContextWindow(row);
    if (contextWindow !== undefined) {
      model.contextWindow = contextWindow;
      specFields.push("contextWindow");
    }
    const maxTokens = readMaxTokens(row);
    if (maxTokens !== undefined) {
      model.maxTokens = maxTokens;
      specFields.push("maxTokens");
    }
    model.reasoning = readReasoningSupport(row);
    model.input = readInputModalities(row);
    if (
      typeof row.reasoning === "boolean" ||
      Array.isArray(row.supported_parameters) ||
      Array.isArray(row.capabilities)
    ) {
      specFields.push("reasoning");
    }
    const architecture = asOptionalRecord(row.architecture);
    const modalities = asOptionalRecord(row.modalities);
    if (
      Array.isArray(row.input) ||
      Array.isArray(architecture?.input_modalities) ||
      Array.isArray(architecture?.inputModalities) ||
      Array.isArray(modalities?.input) ||
      typeof row.supports_vision === "boolean" ||
      readStringList(row.capabilities).some((capability) =>
        capability === "vision" || capability === "image",
      )
    ) {
      specFields.push("input");
    }
    const cost = readCost(row);
    if (cost) {
      model.cost = cost.cost;
      specFields.push("cost");
      model.specCostFields = cost.fields;
    }
    if (specFields.length > 0) model.specFields = specFields;
    models.push(model);
  }

  return models;
}

export function extractModelCatalogPage(
  body: unknown,
  provider: ProviderLike,
): ModelCatalogPage {
  if (Array.isArray(body)) return { rows: body };
  if (!isRecord(body)) throw new Error("Model list response was not a JSON object or array.");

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

  if (provider.api === "ollama" || body.has_more !== true) return { rows };

  const lastRow = rows.filter(isRecord).at(-1);
  const nextCursor =
    readString(body.last_id) ??
    readString(body.next_cursor) ??
    readString(body.nextCursor) ??
    (lastRow ? (readString(lastRow.id) ?? readString(lastRow.name) ?? readString(lastRow.model)) : undefined);
  if (nextCursor === undefined) {
    throw new Error("Model list response reported more pages but did not include a cursor.");
  }
  return { rows, nextCursor };
}
