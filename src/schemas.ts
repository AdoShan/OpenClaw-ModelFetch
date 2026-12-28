import { Type, type Static } from "typebox";
import { MODEL_COST_FIELDS, MODEL_SPEC_FIELDS } from "./model-catalog.js";

const providerIdSchema = Type.String({
  minLength: 1,
  maxLength: 128,
  pattern: "^\\S+$",
});

const regexSchema = Type.String({ maxLength: 1_024 });

export const modelFetchFilterSchema = Type.Object(
  {
    includeRegex: Type.Optional(regexSchema),
    excludeRegex: Type.Optional(regexSchema),
    manualIds: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 512 }), {
        maxItems: 1_000,
        uniqueItems: true,
      }),
    ),
    replace: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type ModelFilterConfig = Static<typeof modelFetchFilterSchema>;

export const modelFetchConfigSchema = Type.Object(
  {
    providers: Type.Optional(
      Type.Record(
        Type.String(),
        Type.Object(
          {
            filter: Type.Optional(modelFetchFilterSchema),
            targetAgents: Type.Optional(
              Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
                maxItems: 256,
                uniqueItems: true,
              }),
            ),
          },
          { additionalProperties: false },
        ),
      ),
    ),
  },
  { additionalProperties: false },
);

export type ModelFetchConfig = Static<typeof modelFetchConfigSchema>;

export const modelFetchParameters = Type.Object(
  {
    provider: Type.String({
      minLength: 1,
      maxLength: 128,
      description:
        "Provider id from models.providers. Only this provider's configured filter is used.",
    }),
    includeRegex: Type.Optional(
      Type.String({
        maxLength: 1_024,
        description:
          "Temporary include regex. When omitted, the provider's persisted includeRegex is used.",
      }),
    ),
    excludeRegex: Type.Optional(
      Type.String({
        maxLength: 1_024,
        description:
          "Temporary exclude regex. Manual IDs are never excluded. When omitted, the provider's persisted excludeRegex is used.",
      }),
    ),
    manualIds: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 512 }), {
        maxItems: 1_000,
        description:
          "Temporary exact model IDs to select. Without includeRegex, only these IDs are selected; with includeRegex, they bypass include/exclude.",
      }),
    ),
    replace: Type.Optional(
      Type.Boolean({
        description:
          "Remove existing models absent from the selected fetched set. Defaults to true.",
      }),
    ),
    dryRun: Type.Optional(
      Type.Boolean({
        description: "Compute and return the planned model list without writing configuration.",
      }),
    ),
  },
  { additionalProperties: false },
);

export type ModelFetchParams = Static<typeof modelFetchParameters>;

/**
 * A model kept in the provider list because a non-agent config consumer still
 * references it, with the config paths that pinned it.
 */
export const protectedModelSchema = Type.Object(
  {
    modelId: Type.String({ minLength: 1, maxLength: 512 }),
    ref: Type.String({ minLength: 1, maxLength: 1_024 }),
    references: Type.Array(Type.String({ maxLength: 1_024 }), { maxItems: 256 }),
  },
  { additionalProperties: false },
);

export type ProtectedModel = Static<typeof protectedModelSchema>;

/**
 * A removal candidate that only differs from a surviving model by letter case.
 */
export const caseVariantSchema = Type.Object(
  {
    removedId: Type.String({ minLength: 1, maxLength: 512 }),
    survivingModelId: Type.String({ minLength: 1, maxLength: 512 }),
  },
  { additionalProperties: false },
);

export type CaseVariant = Static<typeof caseVariantSchema>;

/**
 * The replacement a protected model's references are rewritten to.
 *
 * `targetRef` is the full `provider/model` reference written into the config.
 * `useDefaultModel` marks the case where the target is the agent default
 * model, which the UI shows without naming a concrete provider model.
 */
export const referenceRewriteSchema = Type.Object(
  {
    protectedModelId: Type.String({ minLength: 1, maxLength: 512 }),
    targetRef: Type.String({ minLength: 1, maxLength: 1_024 }),
    useDefaultModel: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type ReferenceRewrite = Static<typeof referenceRewriteSchema>;

export const modelFetchResultSchema = Type.Object(
  {
    provider: providerIdSchema,
    fetched: Type.Integer({ minimum: 0 }),
    selected: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 1_000 }),
    protectedModels: Type.Array(protectedModelSchema, { maxItems: 2_000 }),
    added: Type.Integer({ minimum: 0 }),
    updated: Type.Integer({ minimum: 0 }),
    unchanged: Type.Integer({ minimum: 0 }),
    removed: Type.Integer({ minimum: 0 }),
    replace: Type.Boolean(),
    dryRun: Type.Boolean(),
    configPath: Type.String({ maxLength: 2_048 }),
    persisted: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type ModelFetchToolResult = Static<typeof modelFetchResultSchema>;

export const modelViewSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 512 }),
    name: Type.String({ maxLength: 512 }),
    reasoning: Type.Optional(Type.Boolean()),
    input: Type.Optional(Type.Array(Type.Union([Type.Literal("text"), Type.Literal("image")]))),
    cost: Type.Optional(Type.Object({
      input: Type.Optional(Type.Number({ minimum: 0 })),
      output: Type.Optional(Type.Number({ minimum: 0 })),
      cacheRead: Type.Optional(Type.Number({ minimum: 0 })),
      cacheWrite: Type.Optional(Type.Number({ minimum: 0 })),
    }, { additionalProperties: false })),
    contextWindow: Type.Optional(Type.Integer({ minimum: 1 })),
    maxTokens: Type.Optional(Type.Integer({ minimum: 1 })),
    specFields: Type.Optional(Type.Array(Type.Union([
      Type.Literal("name"),
      Type.Literal("reasoning"),
      Type.Literal("input"),
      Type.Literal("cost"),
      Type.Literal("contextWindow"),
      Type.Literal("maxTokens"),
    ]), { uniqueItems: true, maxItems: MODEL_SPEC_FIELDS.length })),
    specCostFields: Type.Optional(Type.Array(Type.Union([
      Type.Literal("input"),
      Type.Literal("output"),
      Type.Literal("cacheRead"),
      Type.Literal("cacheWrite"),
    ]), { uniqueItems: true, maxItems: MODEL_COST_FIELDS.length })),
  },
  { additionalProperties: false },
);

export type ModelView = Static<typeof modelViewSchema>;

export const providerSummarySchema = Type.Object(
  {
    id: providerIdSchema,
    label: Type.String({ minLength: 1, maxLength: 256 }),
    api: Type.String({ maxLength: 128 }),
    baseUrl: Type.String({ maxLength: 2_048 }),
    configPath: Type.String({ maxLength: 2_048 }),
    filter: modelFetchFilterSchema,
    targetAgents: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      maxItems: 256,
      uniqueItems: true,
    }),
    configuredModels: Type.Array(modelViewSchema, { maxItems: 2_000 }),
    protectedModels: Type.Optional(Type.Array(protectedModelSchema, { maxItems: 2_000 })),
  },
  { additionalProperties: false },
);

export type ProviderSummary = Static<typeof providerSummarySchema>;

export const agentSummarySchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 128 }),
    hasModelAllowlist: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type AgentSummary = Static<typeof agentSummarySchema>;

const emptyInputSchema = Type.Object({}, { additionalProperties: false });
const providerInputSchema = Type.Object(
  { provider: providerIdSchema },
  { additionalProperties: false },
);

export const listProvidersOutputSchema = Type.Object(
  {
    providers: Type.Array(providerSummarySchema, { maxItems: 256 }),
    agents: Type.Array(agentSummarySchema, { maxItems: 512 }),
  },
  { additionalProperties: false },
);

export type ListProvidersOutput = Static<typeof listProvidersOutputSchema>;

export const fetchModelsOutputSchema = Type.Object(
  {
    provider: providerIdSchema,
    fetchedAt: Type.String({ maxLength: 64 }),
    snapshotId: Type.String({ minLength: 1, maxLength: 128 }),
    nextOffset: Type.Optional(Type.Integer({ minimum: 1, maximum: 2_000 })),
    models: Type.Array(modelViewSchema, { maxItems: 2_000 }),
  },
  { additionalProperties: false },
);

export const fetchModelsInputSchema = Type.Object(
  {
    provider: providerIdSchema,
    snapshotId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
    offset: Type.Optional(Type.Integer({ minimum: 0, maximum: 2_000 })),
  },
  { additionalProperties: false },
);

export type FetchModelsOutput = Static<typeof fetchModelsOutputSchema>;
export type FetchModelsInput = Static<typeof fetchModelsInputSchema>;

export const saveStrategyOutputSchema = Type.Object(
  {
    provider: providerIdSchema,
    savedAt: Type.String({ maxLength: 64 }),
    configPath: Type.String({ maxLength: 2_048 }),
    filter: modelFetchFilterSchema,
    targetAgents: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      maxItems: 256,
      uniqueItems: true,
    }),
  },
  { additionalProperties: false },
);

export type SaveStrategyOutput = Static<typeof saveStrategyOutputSchema>;

export const saveStrategyInputSchema = Type.Object(
  {
    provider: providerIdSchema,
    filter: modelFetchFilterSchema,
    targetAgents: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
        maxItems: 256,
        uniqueItems: true,
      }),
    ),
  },
  { additionalProperties: false },
);

export type SaveStrategyInput = Static<typeof saveStrategyInputSchema>;

/**
 * One session whose stale model selection will be cleared when the plan is
 * applied. `label` is a human readable fallback for the session key.
 */
export const affectedSessionSchema = Type.Object(
  {
    sessionKey: Type.String({ minLength: 1, maxLength: 512 }),
    agentId: Type.String({ minLength: 1, maxLength: 128 }),
    label: Type.String({ minLength: 1, maxLength: 512 }),
  },
  { additionalProperties: false },
);

export type AffectedSession = Static<typeof affectedSessionSchema>;

export const applyPlanSchema = Type.Object(
  {
    fingerprint: Type.String({ minLength: 64, maxLength: 64 }),
    fetchedAt: Type.String({ maxLength: 64 }),
    fetchedCount: Type.Integer({ minimum: 0 }),
    addedIds: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 2_000 }),
    removedIds: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 2_000 }),
    protectedModels: Type.Array(protectedModelSchema, { maxItems: 2_000 }),
    caseVariants: Type.Array(caseVariantSchema, { maxItems: 2_000 }),
    defaultModelRef: Type.Optional(Type.String({ maxLength: 1_024 })),
    selectedIds: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 2_000 }),
    unchangedCount: Type.Integer({ minimum: 0 }),
    affectedSessions: Type.Array(affectedSessionSchema, { maxItems: 2_000 }),
  },
  { additionalProperties: false },
);

export type ApplyPlan = Static<typeof applyPlanSchema>;

export const previewApplyOutputSchema = Type.Object(
  {
    provider: providerIdSchema,
    plan: Type.Object(
      {
        fingerprint: Type.String({ minLength: 64, maxLength: 64 }),
        removedIds: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 2_000 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type PreviewApplyOutput = Static<typeof previewApplyOutputSchema>;

export const applyStrategyInputSchema = Type.Object(
  {
    provider: providerIdSchema,
    fingerprint: Type.String({ minLength: 64, maxLength: 64 }),
    expectedRemovals: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 2_000 }),
    referenceRewrites: Type.Optional(
      Type.Array(referenceRewriteSchema, { maxItems: 2_000 }),
    ),
    targetAgents: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
        maxItems: 256,
        uniqueItems: true,
      }),
    ),
  },
  { additionalProperties: false },
);

export type ApplyStrategyInput = Static<typeof applyStrategyInputSchema>;

export const applyStrategyOutputSchema = Type.Object(
  {
    provider: providerIdSchema,
    persisted: Type.Boolean(),
    configPath: Type.String({ maxLength: 2_048 }),
    fetchedAt: Type.String({ maxLength: 64 }),
    fetchedCount: Type.Integer({ minimum: 0 }),
    added: Type.Integer({ minimum: 0 }),
    updated: Type.Integer({ minimum: 0 }),
    unchanged: Type.Integer({ minimum: 0 }),
    removed: Type.Integer({ minimum: 0 }),
    selectedCount: Type.Integer({ minimum: 0 }),
    protectedCount: Type.Integer({ minimum: 0 }),
    targetAgents: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      maxItems: 256,
      uniqueItems: true,
    }),
    syncedAgents: Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
      maxItems: 256,
      uniqueItems: true,
    }),
    sessionSelectionResets: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ApplyStrategyOutput = Static<typeof applyStrategyOutputSchema>;

export { emptyInputSchema, providerInputSchema };
