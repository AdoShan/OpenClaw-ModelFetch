import { describe, expect, it } from "vitest";
import {
  buildReferenceRewrites,
  buildRewriteCandidates,
  DEFAULT_MODEL_OPTION,
  defaultRewriteChoice,
  KEEP_MODEL_OPTION,
} from "./reference-review.js";
import type { ApplyPlan, ModelView, ProtectedModel } from "./schemas.js";

const models: ModelView[] = [
  { id: "removed/model", name: "Removed" },
  { id: "new/model", name: "New" },
  { id: "protected/model", name: "Protected" },
  { id: "new/model", name: "Duplicate" },
];
const protectedModel: ProtectedModel = {
  modelId: "protected/model", ref: "openrouter/protected/model", references: ["hooks.gmail.model"],
};
function plan(overrides: Partial<ApplyPlan> = {}): ApplyPlan {
  return {
    fingerprint: "a".repeat(64), fetchedAt: "2026-12-14T00:00:00.000Z", fetchedCount: models.length,
    addedIds: ["new/model"], removedIds: ["removed/model"], protectedModels: [protectedModel],
    caseVariants: [], selectedIds: ["new/model"], unchangedCount: 0, affectedSessions: [], ...overrides,
  };
}

describe("reference review", () => {
  it("keeps only surviving or protected unique targets", () => {
    expect(buildRewriteCandidates("openrouter", plan(), models)).toEqual([
      { ref: "openrouter/new/model", label: "new/model" },
      { ref: "openrouter/protected/model", label: "protected/model" },
    ]);
  });
  it("prefers a case variant, then a valid default, then keep", () => {
    const variant: ProtectedModel = { modelId: "MiniMax-M3", ref: "openrouter/MiniMax-M3", references: [] };
    const candidates = buildRewriteCandidates("openrouter", plan({
      selectedIds: ["minimax-m3", "MiniMax-M3"],
      removedIds: [],
      protectedModels: [variant],
    }), [
      { id: "minimax-m3", name: "MiniMax" }, { id: "MiniMax-M3", name: "MiniMax" },
    ]);
    expect(defaultRewriteChoice(variant, candidates, "openrouter/minimax-m3")).toBe("openrouter/minimax-m3");
    expect(defaultRewriteChoice(protectedModel, candidates, "openrouter/minimax-m3")).toBe(DEFAULT_MODEL_OPTION);
    expect(defaultRewriteChoice(protectedModel, candidates, "other/default")).toBe(KEEP_MODEL_OPTION);
  });
  it("serializes default and keep selections", () => {
    const candidates = buildRewriteCandidates("openrouter", plan(), models);
    expect(buildReferenceRewrites(
      [protectedModel],
      new Map([[protectedModel.modelId, DEFAULT_MODEL_OPTION]]),
      candidates,
      "openrouter/new/model",
    )).toEqual([{
      protectedModelId: "protected/model",
      targetRef: "openrouter/new/model",
      useDefaultModel: true,
    }]);
    expect(buildReferenceRewrites(
      [protectedModel],
      new Map([[protectedModel.modelId, "openrouter/new/model"]]),
      candidates,
      "openrouter/new/model",
    )).toEqual([{
      protectedModelId: "protected/model",
      targetRef: "openrouter/new/model",
      useDefaultModel: false,
    }]);
    expect(buildReferenceRewrites(
      [protectedModel],
      new Map([[protectedModel.modelId, KEEP_MODEL_OPTION]]),
      candidates,
      "openrouter/new/model",
    )).toEqual([]);
  });
});
