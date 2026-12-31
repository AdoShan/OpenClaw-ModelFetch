import { createHash, randomUUID } from "node:crypto";
import { Value } from "typebox/value";
import type {
  OpenClawPluginApi,
  PluginJsonValue,
  PluginSessionActionContext,
} from "openclaw/plugin-sdk/core";
import { listConfiguredAgentEntries } from "./agent-config.js";
import { normalizeTargetAgentIds } from "./agent-targets.js";
import { modelFetchContract } from "./contract.js";
import {
  MODEL_FETCH_ERROR_CODES,
  MODEL_FETCH_OPERATION_ERROR_MESSAGES,
  ModelFetchOperationError,
} from "./operation-errors.js";
import { resolveProviderStrategy } from "./provider-strategy.js";
import {
  fetchProviderModels,
  getProvider,
  mergeModels,
  resolveApiKey,
  selectFetchedModels,
  syncAgentModelEntries,
  syncConfiguredModelPolicyAllow,
  type ModelFetchConfig,
  type ModelFilterConfig,
} from "./model-fetch.js";
import type { ModelDefinitionLike, ProviderLike } from "./model-catalog.js";
import {
  applyModelReferenceProtection,
  collectCaseVariantRelations,
  collectModelReferenceUsages,
  resolveDefaultModelRef,
  validateReferenceRewrites,
} from "./model-references.js";
import { runModelFetch } from "./agent-tool.js";
import {
  mutateConfigFileWithRetry,
  readSourceConfigSnapshot,
  replaceProviderModels,
  sameProviderModels,
} from "./model-replacement.js";
import {
  createModelFetchSessionCleanup,
  type SessionSelectionScope,
  type SessionStoreRuntime,
} from "./session-cleanup.js";
import type {
  ApplyPlan,
  AgentSummary,
  ApplyStrategyInput,
  ApplyStrategyOutput,
  CaseVariant,
  FetchModelsOutput,
  FetchModelsInput,
  ListProvidersOutput,
  ModelFetchParams,
  ModelView,
  ProviderSummary,
  ProtectedModel,
  SaveStrategyInput,
  SaveStrategyOutput,
} from "./schemas.js";

type MutableConfig = {
  agents?: {
    entries?: Record<
      string,
      | {
          modelPolicy?: {
            allow?: unknown;
          };
        }
      | undefined
    >;
  };
  models?: {
    providers?: Record<string, ProviderLike | undefined>;
  };
  plugins?: {
    entries?: Record<string, Record<string, unknown> | undefined>;
  };
};

type ComputedPlan = {
  providerId: string;
  provider: ProviderLike;
  filter: ModelFilterConfig;
  fetched: ModelDefinitionLike[];
  fetchedAt: string;
  existingIds: string[];
  addedIds: string[];
  updatedCount: number;
  removedIds: string[];
  selectedIds: string[];
  unchangedCount: number;
  protectedModels: ProtectedModel[];
  caseVariants: CaseVariant[];
  defaultModelRef?: string;
  fingerprint: string;
  finalModels: ModelDefinitionLike[];
  existingModels: ModelDefinitionLike[];
  mergedModels: ModelDefinitionLike[];
};

type PreviewApplyResult = {
  provider: string;
  plan: ApplyPlan;
};

type ApplyStrategyResult = Omit<
  ApplyStrategyOutput,
  "selectedCount" | "protectedCount"
> & {
  selectedIds: string[];
  protectedModels: ProtectedModel[];
  rewrittenReferences: string[];
  resetSessionKeys: string[];
};

export type ModelFetchOperations = ReturnType<typeof createModelFetchOperations>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toModelView(model: ModelDefinitionLike): ModelView {
  return {
    id: model.id,
    name: model.name || model.id,
    ...(typeof model.reasoning === "boolean" ? { reasoning: model.reasoning } : {}),
    ...(Array.isArray(model.input) ? { input: [...model.input] } : {}),
    ...(isRecord(model.cost) ? { cost: { ...model.cost } as ModelView["cost"] } : {}),
    ...(typeof model.contextWindow === "number" && model.contextWindow > 0
      ? { contextWindow: Math.floor(model.contextWindow) }
      : {}),
    ...(typeof model.maxTokens === "number" && model.maxTokens > 0
      ? { maxTokens: Math.floor(model.maxTokens) }
      : {}),
    ...(model.specFields ? { specFields: [...model.specFields] } : {}),
    ...(model.specCostFields ? { specCostFields: [...model.specCostFields] } : {}),
  };
}

function normalizeFilter(filter: ModelFilterConfig): ModelFilterConfig {
  const normalized: ModelFilterConfig = {
    manualIds: [
      ...new Set(
        (filter.manualIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0),
      ),
    ],
    replace: true,
  };

  if (typeof filter.includeRegex === "string") normalized.includeRegex = filter.includeRegex;
  if (typeof filter.excludeRegex === "string") normalized.excludeRegex = filter.excludeRegex;

  return normalized;
}

function configPath(providerId: string): string {
  return `models.providers.${providerId}.models`;
}

function planFingerprint(input: {
  providerId: string;
  filter: ModelFilterConfig;
  fetched: ModelDefinitionLike[];
  existing: ModelDefinitionLike[];
  selectedIds: string[];
  addedIds: string[];
  removedIds: string[];
  protectedModels: ProtectedModel[];
  defaultModelRef?: string;
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        provider: input.providerId,
        filter: input.filter,
        fetched: input.fetched,
        existing: input.existing,
        selected: input.selectedIds,
        added: input.addedIds,
        removed: input.removedIds,
        protected: input.protectedModels.map((entry) => ({
          modelId: entry.modelId,
          references: entry.references,
        })),
        defaultModelRef: input.defaultModelRef,
      }),
    )
    .digest("hex");
}

function sorted(ids: readonly string[]): string[] {
  return [...ids].sort((left, right) => left.localeCompare(right));
}

function sameStringSets(left: readonly string[], right: readonly string[]): boolean {
  const leftSorted = sorted(left);
  const rightSorted = sorted(right);
  return (
    leftSorted.length === rightSorted.length &&
    leftSorted.every((value, index) => value === rightSorted[index])
  );
}

function sameProviderEndpoint(left: ProviderLike, right: ProviderLike): boolean {
  return left.baseUrl === right.baseUrl && left.api === right.api;
}

function ensurePluginEntry(
  draft: MutableConfig,
  providerId: string,
  filter: ModelFilterConfig,
  targetAgents: readonly string[] = [],
) {
  draft.plugins ??= {};
  draft.plugins.entries ??= {};

  const existingEntry = draft.plugins.entries["model-fetch"];
  const entry = isRecord(existingEntry) ? existingEntry : {};
  const pluginConfig = isRecord(entry.config) ? entry.config : {};
  const providers = isRecord(pluginConfig.providers) ? pluginConfig.providers : {};
  const existingProvider = isRecord(providers[providerId]) ? providers[providerId] : {};

  providers[providerId] = {
    ...existingProvider,
    filter,
    targetAgents: normalizeTargetAgentIds(targetAgents),
  };
  pluginConfig.providers = providers;
  entry.config = pluginConfig;
  draft.plugins.entries["model-fetch"] = entry;
}

export function createModelFetchOperations({
  api,
  factoryConfig,
  fetchModels = fetchProviderModels,
  now = () => new Date(),
  sessionStore,
}: {
  api: OpenClawPluginApi;
  factoryConfig?: ModelFetchConfig;
  fetchModels?: typeof fetchProviderModels;
  now?: () => Date;
  sessionStore?: Partial<SessionStoreRuntime>;
}) {
  const fetchPageSize = 100;
  const snapshotTtlMs = 120_000;
  const maxFetchSnapshots = 4;
  const fetchSnapshots = new Map<string, {
    providerId: string;
    fetchedAt: string;
    expiresAt: number;
    models: ModelView[];
  }>();
  const runtime = api.runtime;
  const sessionCleanup = createModelFetchSessionCleanup({
    currentConfig: () => runtime.config.current(),
    sessionStore,
  });

  function currentConfig(): unknown {
    return runtime.config.current();
  }

  function savedFilter(providerId: string, config = currentConfig()): ModelFilterConfig {
    return normalizeFilter(resolveProviderStrategy(providerId, config, factoryConfig).filter);
  }

  function savedTargetAgents(providerId: string, config = currentConfig()): string[] {
    return resolveProviderStrategy(providerId, config, factoryConfig).targetAgents;
  }

  async function operationConfigSource(): Promise<unknown> {
    const fallback = currentConfig();
    try {
      return (await readSourceConfigSnapshot()) ?? fallback;
    } catch {
      return fallback;
    }
  }

  /**
   * Models kept only because of a reference are absent from `removedIds`, so the
   * protection set has to be recomputed over removals plus protected models.
   * Called against the write draft, this also catches references that appeared
   * after the user confirmed the preview.
   */
  function referenceProtectionDrift(
    config: unknown,
    providerId: string,
    computed: ComputedPlan,
  ): boolean {
    const current = collectModelReferenceUsages(config, providerId, [
      ...computed.removedIds,
      ...computed.protectedModels.map((entry) => entry.modelId),
    ]);
    return JSON.stringify(current) !== JSON.stringify(computed.protectedModels);
  }

  async function fetchModelsForProvider(
    providerId: string,
    sourceConfig: unknown,
  ): Promise<{
    provider: ProviderLike;
    fetched: ModelDefinitionLike[];
    fetchedAt: string;
    config: unknown;
  }> {
    const provider = getProvider(sourceConfig, providerId);
    const runtimeConfig = currentConfig();
    let networkProvider = provider;
    let authConfig = sourceConfig;
    try {
      networkProvider = getProvider(runtimeConfig, providerId);
      authConfig = runtimeConfig;
    } catch {
      // Runtime may not know a provider persisted while reload is deferred.
    }
    const apiChanged =
      provider.api !== undefined &&
      networkProvider.api !== undefined &&
      provider.api !== networkProvider.api;
    if (provider.baseUrl !== networkProvider.baseUrl || apiChanged) {
      throw new ModelFetchOperationError(
        MODEL_FETCH_ERROR_CODES.providerChanged,
        MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.providerChanged],
      );
    }
    const apiKey = await resolveApiKey(api, providerId, networkProvider, authConfig);
    const fetched = await fetchModels({
      providerId,
      provider: networkProvider,
      apiKey,
    });
    return {
      provider,
      fetched,
      fetchedAt: now().toISOString(),
      config: sourceConfig,
    };
  }

  async function computePlan(
    providerId: string,
    sourceConfig: unknown,
  ): Promise<ComputedPlan> {
    const { provider, fetched, fetchedAt } = await fetchModelsForProvider(
      providerId,
      sourceConfig,
    );
    const filter = savedFilter(providerId, sourceConfig);
    const existing = provider.models ?? [];
    const selected = selectFetchedModels(fetched, filter);
    const merge = mergeModels({ existing, selected, filter });
    const protection = applyModelReferenceProtection({
      existing,
      merged: merge.models,
      providerId,
      config: sourceConfig,
    });
    const existingIds = existing.map((model) => model.id);
    const finalIds = new Set(protection.models.map((model) => model.id));
    const existingSet = new Set(existingIds);
    const removedIds = existingIds.filter((id) => !finalIds.has(id));
    const addedIds = merge.models
      .filter((model) => !existingSet.has(model.id))
      .map((model) => model.id);
    const defaultModelRef = resolveDefaultModelRef(sourceConfig);
    const fingerprint = planFingerprint({
      providerId,
      filter,
      fetched,
      existing,
      selectedIds: merge.selectedIds,
      addedIds,
      removedIds,
      protectedModels: protection.protectedModels,
      defaultModelRef,
    });

    const caseVariants = collectCaseVariantRelations(
      removedIds,
      protection.models.map((model) => model.id),
    );
    return {
      providerId,
      provider,
      filter,
      fetched,
      fetchedAt,
      existingIds,
      addedIds,
      updatedCount: merge.updated,
      removedIds,
      selectedIds: merge.selectedIds,
      unchangedCount: merge.unchanged,
      protectedModels: protection.protectedModels,
      caseVariants,
      defaultModelRef,
      fingerprint,
      finalModels: protection.models,
      existingModels: existing,
      mergedModels: merge.models,
    };
  }

  async function listProviders(): Promise<ListProvidersOutput> {
    const config = await operationConfigSource();
    const providers = (config as MutableConfig | undefined)?.models?.providers ?? {};
    const result: ProviderSummary[] = [];
    const agents: AgentSummary[] = listConfiguredAgentEntries(config)
      .map(({ id, entry }) => ({
        id,
        hasModelAllowlist:
          Array.isArray(entry?.modelPolicy?.allow) && entry.modelPolicy.allow.length > 0,
      }))
      .sort((left, right) => left.id.localeCompare(right.id));

    for (const providerId of Object.keys(providers).sort((left, right) =>
      left.localeCompare(right),
    )) {
      let provider: ProviderLike;
      try {
        provider = getProvider(config, providerId);
      } catch {
        continue;
      }
      result.push({
        id: providerId,
        label: provider.name?.trim() || providerId,
        api: provider.api?.trim() || "unknown",
        baseUrl: provider.baseUrl,
        configPath: configPath(providerId),
        filter: savedFilter(providerId, config),
        targetAgents: savedTargetAgents(providerId, config),
        configuredModels: (provider.models ?? []).map(toModelView),
        protectedModels: collectModelReferenceUsages(
          config,
          providerId,
          (provider.models ?? []).map((model) => model.id),
        ),
      });
    }

    return { providers: result, agents };
  }

  async function fetchModelsForUi(input: FetchModelsInput): Promise<FetchModelsOutput> {
    const offset = input.offset ?? 0;
    let snapshot = input.snapshotId ? fetchSnapshots.get(input.snapshotId) : undefined;
    const nowMs = Date.now();
    for (const [id, candidate] of fetchSnapshots) {
      if (candidate.expiresAt <= nowMs) fetchSnapshots.delete(id);
    }

    if (snapshot && (snapshot.expiresAt <= nowMs || snapshot.providerId !== input.provider)) {
      fetchSnapshots.delete(input.snapshotId!);
      snapshot = undefined;
    }
    if (input.snapshotId && !snapshot) {
      throw new ModelFetchOperationError(
        MODEL_FETCH_ERROR_CODES.operationFailed,
        "The remote model snapshot expired. Fetch the provider again.",
      );
    }
    if (!snapshot) {
      const { fetched, fetchedAt } = await fetchModelsForProvider(
        input.provider,
        await operationConfigSource(),
      );
      const snapshotId = randomUUID();
      snapshot = {
        providerId: input.provider,
        fetchedAt,
        expiresAt: nowMs + snapshotTtlMs,
        models: fetched.map(toModelView),
      };
      while (fetchSnapshots.size >= maxFetchSnapshots) {
        const oldest = fetchSnapshots.keys().next().value;
        if (oldest === undefined) break;
        fetchSnapshots.delete(oldest);
      }
      fetchSnapshots.set(snapshotId, snapshot);
      input = { ...input, snapshotId };
    }

    if (offset > snapshot.models.length) {
      throw new ModelFetchOperationError(
        MODEL_FETCH_ERROR_CODES.invalidInput,
        "The requested model page is outside the current snapshot.",
      );
    }
    const models = snapshot.models.slice(offset, offset + fetchPageSize);
    const nextOffset = offset + models.length;
    return {
      provider: input.provider,
      fetchedAt: snapshot.fetchedAt,
      snapshotId: input.snapshotId!,
      ...(nextOffset < snapshot.models.length ? { nextOffset } : {}),
      models,
    };
  }

  async function saveStrategy({
    provider,
    filter,
    targetAgents,
  }: SaveStrategyInput): Promise<SaveStrategyOutput> {
    const config = await operationConfigSource();
    getProvider(config, provider);
    const nextFilter = normalizeFilter(filter);
    selectFetchedModels([], nextFilter);

    const nextTargetAgents =
      targetAgents === undefined
        ? savedTargetAgents(provider, config)
        : normalizeTargetAgentIds(targetAgents);

    const result = await mutateConfigFileWithRetry(runtime, {
      base: "source",
      afterWrite: { mode: "auto" },
      mutate: (draft) => {
        ensurePluginEntry(draft as MutableConfig, provider, nextFilter, nextTargetAgents);
      },
    });

    return {
      provider,
      savedAt: now().toISOString(),
      configPath: result.path,
      filter: nextFilter,
      targetAgents: nextTargetAgents,
    };
  }

  async function previewApply(
    provider: string,
    scope: SessionSelectionScope = {},
  ): Promise<PreviewApplyResult> {
    const computed = await computePlan(provider, await operationConfigSource());
    const affectedSessions = await sessionCleanup.affectedSessions(
      provider,
      computed.removedIds,
      scope,
    );
    const plan: ApplyPlan = {
      fingerprint: computed.fingerprint,
      fetchedAt: computed.fetchedAt,
      fetchedCount: computed.fetched.length,
      addedIds: computed.addedIds,
      removedIds: computed.removedIds,
      protectedModels: computed.protectedModels,
      caseVariants: computed.caseVariants,
      ...(computed.defaultModelRef !== undefined
        ? { defaultModelRef: computed.defaultModelRef }
        : {}),
      selectedIds: computed.selectedIds,
      unchangedCount: computed.unchangedCount,
      affectedSessions,
    };
    return {
      provider,
      plan,
    };
  }

  async function applyStrategy(
    {
      provider,
      fingerprint,
      expectedRemovals,
      referenceRewrites,
      targetAgents,
    }: ApplyStrategyInput,
    scope: SessionSelectionScope = {},
  ): Promise<ApplyStrategyResult> {
    const sourceConfig = await operationConfigSource();
    const computed = await computePlan(provider, sourceConfig);
    if (computed.fingerprint !== fingerprint) {
      throw new ModelFetchOperationError(
        MODEL_FETCH_ERROR_CODES.staleConfirmation,
        MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.staleConfirmation],
      );
    }
    if (!sameStringSets(computed.removedIds, expectedRemovals)) {
      throw new ModelFetchOperationError(
        MODEL_FETCH_ERROR_CODES.removalsMismatch,
        MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.removalsMismatch],
      );
    }

    const rewrites = validateReferenceRewrites(referenceRewrites, {
      providerId: computed.providerId,
      protectedModels: computed.protectedModels,
      finalModelIds: computed.finalModels.map((model) => model.id),
      removedIds: computed.removedIds,
    });

    const nextTargetAgents = normalizeTargetAgentIds(
      targetAgents ?? savedTargetAgents(provider, sourceConfig),
    );
    let syncedAgents: string[] = [];
    let rewrittenReferences: string[] = [];
    let removedIds = computed.removedIds;
    let finalProtectedModels = computed.protectedModels;

    const result = await mutateConfigFileWithRetry(runtime, {
      base: "source",
      afterWrite: { mode: "auto" },
      mutate: (draft) => {
        rewrittenReferences.length = 0;
        syncedAgents = [];
        removedIds = computed.removedIds;
        finalProtectedModels = computed.protectedModels;

        const config = draft as MutableConfig;
        const target = getProvider(config, provider);
        const modelsMatch =
          sameProviderModels(
            target,
            target.models ?? [],
            computed.provider,
            computed.existingModels,
          ) &&
          sameProviderModels(
            computed.provider,
            computed.existingModels,
            target,
            target.models ?? [],
          );
        if (!sameProviderEndpoint(target, computed.provider) || !modelsMatch) {
          throw new ModelFetchOperationError(
            MODEL_FETCH_ERROR_CODES.providerChanged,
            MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.providerChanged],
          );
        }
        const currentFilter = normalizeFilter(
          resolveProviderStrategy(provider, config, factoryConfig).filter,
        );
        if (JSON.stringify(currentFilter) !== JSON.stringify(computed.filter)) {
          throw new ModelFetchOperationError(
            MODEL_FETCH_ERROR_CODES.strategyChanged,
            MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.strategyChanged],
          );
        }
        if (referenceProtectionDrift(config, provider, computed)) {
          throw new ModelFetchOperationError(
            MODEL_FETCH_ERROR_CODES.referencesChanged,
            MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.referencesChanged],
          );
        }

        const replacement = replaceProviderModels(config, {
          providerId: provider,
          provider: computed.provider,
          existingModels: computed.existingModels,
          mergedModels: computed.mergedModels,
          rewrites,
          caseVariants: computed.caseVariants,
          targetAgents: nextTargetAgents,
        });
        removedIds = replacement.removedIds;
        finalProtectedModels = replacement.protectedModels;
        rewrittenReferences = replacement.rewrittenReferences;
        syncedAgents = replacement.syncedAgents;
      },
    });

    // The session list is re-read after the write so the cleanup sees the
    // latest state and honours locks taken since the preview.
    const resetSessionKeys = await sessionCleanup.reset({
      providerId: provider,
      removedIds,
      scope,
    });

    return {
      provider,
      persisted: true,
      configPath: result.path,
      fetchedAt: computed.fetchedAt,
      fetchedCount: computed.fetched.length,
      added: computed.addedIds.length,
      updated: computed.updatedCount,
      unchanged: computed.unchangedCount,
      removed: removedIds.length,
      selectedIds: computed.selectedIds,
      protectedModels: finalProtectedModels,
      rewrittenReferences,
      targetAgents: nextTargetAgents,
      syncedAgents,
      sessionSelectionResets: resetSessionKeys.length,
      resetSessionKeys,
    };
  }

  async function refreshProvider(params: ModelFetchParams) {
    return runModelFetch({
      api,
      factoryConfig,
      fetchModels,
      params,
      sessionCleanup,
    });
  }

  return {
    listProviders,
    fetchModels: fetchModelsForUi,
    saveStrategy,
    previewApply,
    applyStrategy,
    refreshProvider,
  };
}

export function registerModelFetchOperations(
  api: OpenClawPluginApi,
  options: {
    factoryConfig?: ModelFetchConfig;
    fetchModels?: typeof fetchProviderModels;
    now?: () => Date;
  } = {},
): ModelFetchOperations {
  const operations = createModelFetchOperations({ api, ...options });
  const handlers: Record<
    string,
    (input: unknown, context: PluginSessionActionContext) => Promise<unknown>
  > = {
    "providers.list": () => operations.listProviders(),
    "models.fetch": (input) => operations.fetchModels(input as FetchModelsInput),
    "strategy.save": (input) => operations.saveStrategy(input as SaveStrategyInput),
    "strategy.preview": async (input, context) => {
      const output = await operations.previewApply((input as { provider: string }).provider, {
        sessionKey: context.sessionKey,
        agentId: context.agentId,
      });
      return {
        provider: output.provider,
        plan: {
          fingerprint: output.plan.fingerprint,
          removedIds: output.plan.removedIds,
        },
      };
    },
    "strategy.apply": async (input, context) => {
      const output = await operations.applyStrategy(input as ApplyStrategyInput, {
        sessionKey: context.sessionKey,
        agentId: context.agentId,
      });
      return {
        provider: output.provider,
        persisted: output.persisted,
        configPath: output.configPath,
        fetchedAt: output.fetchedAt,
        fetchedCount: output.fetchedCount,
        added: output.added,
        updated: output.updated,
        unchanged: output.unchanged,
        removed: output.removed,
        selectedCount: output.selectedIds.length,
        protectedCount: output.protectedModels.length,
        targetAgents: output.targetAgents,
        syncedAgents: output.syncedAgents,
        sessionSelectionResets: output.sessionSelectionResets,
      };
    },
    "provider.refresh": (input) =>
      operations.refreshProvider(input as ModelFetchParams),
  };

  for (const [id, operation] of Object.entries(modelFetchContract.operations)) {
    api.session.controls.registerSessionAction({
      id,
      description: operation.description,
      schema: operation.input as unknown as PluginJsonValue,
      requiredScopes: [operation.kind === "query" ? "operator.read" : "operator.write"],
      handler: async (context: PluginSessionActionContext) => {
        const payload = context.payload ?? {};
        if (!Value.Check(operation.input, payload)) {
          return {
            ok: false,
            error: `Invalid payload for ${id}.`,
            code: MODEL_FETCH_ERROR_CODES.invalidInput,
          };
        }
        try {
          const handler = handlers[id];
          if (!handler) {
            return {
              ok: false,
              error: `Missing handler for ${id}.`,
              code: MODEL_FETCH_ERROR_CODES.operationFailed,
            };
          }
          return {
            ok: true,
            result: (await handler(payload, context)) as PluginJsonValue,
          };
        } catch (error) {
          return {
            ok: false,
            error: errorMessage(error),
            code: error instanceof ModelFetchOperationError
              ? error.code
              : MODEL_FETCH_ERROR_CODES.operationFailed,
          };
        }
      },
    });
  }

  return operations;
}
