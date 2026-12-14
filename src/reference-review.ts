import type {
  ApplyPlan,
  ModelView,
  ProtectedModel,
  ReferenceRewrite,
} from "./schemas.js";

export const DEFAULT_MODEL_OPTION = "__default_model__";
export const KEEP_MODEL_OPTION = "__keep_model__";

export type RewriteCandidate = {
  ref: string;
  label: string;
};

export function buildRewriteCandidates(
  providerId: string,
  plan: ApplyPlan,
  models: readonly ModelView[],
): RewriteCandidate[] {
  const removed = new Set(plan.removedIds);
  const surviving = new Set(plan.selectedIds);
  const protectedIds = new Set(plan.protectedModels.map((entry) => entry.modelId));
  const candidates: RewriteCandidate[] = [];
  const seen = new Set<string>();
  for (const model of models) {
    if (removed.has(model.id)) continue;
    if (!surviving.has(model.id) && !protectedIds.has(model.id)) continue;
    if (seen.has(model.id)) continue;
    seen.add(model.id);
    candidates.push({
      ref: `${providerId}/${model.id}`,
      label: model.id,
    });
  }
  return candidates;
}

export function caseVariantChoice(
  entry: ProtectedModel,
  candidates: readonly RewriteCandidate[],
): string | undefined {
  const lowerId = entry.modelId.toLowerCase();
  return candidates.find(
    (candidate) =>
      candidate.ref !== entry.ref && candidate.label.toLowerCase() === lowerId,
  )?.ref;
}

export function defaultRewriteChoice(
  entry: ProtectedModel,
  candidates: readonly RewriteCandidate[],
  defaultModelRef: string | undefined,
): string {
  const variant = caseVariantChoice(entry, candidates);
  if (variant) return variant;
  return defaultModelRef &&
    candidates.some((candidate) => candidate.ref === defaultModelRef)
    ? DEFAULT_MODEL_OPTION
    : KEEP_MODEL_OPTION;
}

export function buildReferenceRewrites(
  protectedModels: readonly ProtectedModel[],
  selections: ReadonlyMap<string, string>,
  candidates: readonly RewriteCandidate[],
  defaultModelRef: string | undefined,
): ReferenceRewrite[] {
  const rewrites: ReferenceRewrite[] = [];
  for (const entry of protectedModels) {
    const choice = selections.get(entry.modelId) ??
      defaultRewriteChoice(entry, candidates, defaultModelRef);
    if (choice === KEEP_MODEL_OPTION) continue;
    if (choice === DEFAULT_MODEL_OPTION) {
      if (!defaultModelRef) continue;
      rewrites.push({
        protectedModelId: entry.modelId,
        targetRef: defaultModelRef,
        useDefaultModel: true,
      });
      continue;
    }
    if (choice) {
      rewrites.push({
        protectedModelId: entry.modelId,
        targetRef: choice,
        useDefaultModel: false,
      });
    }
  }
  return rewrites;
}
