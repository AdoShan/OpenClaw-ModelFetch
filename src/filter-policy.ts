import type { ModelFilterConfig } from "./schemas.js";

export type ModelFilterField = "includeRegex" | "excludeRegex";

export type ModelFilterError = {
  field: ModelFilterField;
  message: string;
};

export type ModelFilterEvaluation<T> = {
  selected: T[];
  error?: ModelFilterError;
};

/** The canonical selection policy shared by the Control UI and Agent tool. */
export function evaluateModelFilter<T extends { id: string }>(
  models: readonly T[],
  filter: ModelFilterConfig,
): ModelFilterEvaluation<T> {
  let include: RegExp | undefined;
  let exclude: RegExp | undefined;

  try {
    include = filter.includeRegex ? new RegExp(filter.includeRegex) : undefined;
  } catch (error) {
    return {
      selected: [],
      error: {
        field: "includeRegex",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  try {
    exclude = filter.excludeRegex ? new RegExp(filter.excludeRegex) : undefined;
  } catch (error) {
    return {
      selected: [],
      error: {
        field: "excludeRegex",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  const manualIds = new Set(
    (filter.manualIds ?? []).map((id) => id.trim()).filter(Boolean),
  );
  const manualOnly = include === undefined && manualIds.size > 0;
  const seen = new Set<string>();
  const selected: T[] = [];

  for (const model of models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    const isManual = manualIds.has(id);
    if (manualOnly) {
      if (!isManual) continue;
    } else if (!isManual && ((include !== undefined && !include.test(id)) || exclude?.test(id))) {
      continue;
    }
    seen.add(id);
    selected.push(model);
  }

  return { selected };
}
