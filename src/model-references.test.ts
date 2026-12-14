import { describe, expect, it } from "vitest";
import { validateReferenceRewrites } from "./model-references.js";
import type { ProtectedModel, ReferenceRewrite } from "./schemas.js";

const protectedModels: ProtectedModel[] = [
  { modelId: "old-a", ref: "openrouter/old-a", references: ["hooks.a.model"] },
  { modelId: "old-b", ref: "openrouter/old-b", references: ["hooks.b.model"] },
];
const context = {
  providerId: "openrouter",
  protectedModels,
  finalModelIds: ["kept", "old-a", "old-b"],
  removedIds: ["removed"],
};
const rewrite = (protectedModelId: string, targetRef: string): ReferenceRewrite => ({
  protectedModelId,
  targetRef,
  useDefaultModel: false,
});

describe("reference rewrite validation", () => {
  it("normalizes provider-scoped rewrites to concrete source and destination refs", () => {
    expect(validateReferenceRewrites([rewrite(" old-a ", " openrouter/kept ")], context))
      .toEqual([{
        protectedModelId: "old-a",
        fromRef: "openrouter/old-a",
        toRef: "openrouter/kept",
      }]);
  });

  it("ignores later duplicates after validating and keeping the first choice", () => {
    expect(validateReferenceRewrites([
      rewrite("old-a", "openrouter/kept"),
      rewrite("old-a", "other-provider/not-used"),
    ], context)).toEqual([{
      protectedModelId: "old-a",
      fromRef: "openrouter/old-a",
      toRef: "openrouter/kept",
    }]);
  });

  it.each([
    [rewrite("not-protected", "openrouter/kept"), /不在本次保留列表/],
    [rewrite("old-a", "other-provider/kept"), /不属于当前 Provider/],
    [rewrite("old-a", "openrouter/"), /无效/],
    [rewrite("old-a", "openrouter/removed"), /也会被删除/],
    [rewrite("old-a", "openrouter/not-in-plan"), /也会被删除/],
  ] as const)("rejects an unsafe rewrite", (entry, message) => {
    expect(() => validateReferenceRewrites([entry], context)).toThrow(message);
  });

  it("rejects rewrite chains between protected models", () => {
    expect(() => validateReferenceRewrites([
      rewrite("old-a", "openrouter/old-b"),
      rewrite("old-b", "openrouter/kept"),
    ], context)).toThrow(/也会在本次操作中被改写/);
  });

  it("allows a protected model to remain the explicit destination", () => {
    expect(validateReferenceRewrites([rewrite("old-a", "openrouter/old-a")], context))
      .toEqual([{
        protectedModelId: "old-a",
        fromRef: "openrouter/old-a",
        toRef: "openrouter/old-a",
      }]);
  });
});
