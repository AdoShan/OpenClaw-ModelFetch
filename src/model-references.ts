import {
  listAuthoredAgentEntries,
  listConfiguredAgentEntries,
} from "./agent-config.js";
import type { ProtectedModel, ReferenceRewrite } from "./schemas.js";

type ModelReference = {
  path: string;
  read: () => string | undefined;
  write: (target: string) => boolean;
};

type ModelReferenceVisitor = (reference: ModelReference) => void;
type ModelRefPair = { fromRef: string; toRef: string };

export type NormalizedReferenceRewrite = {
  protectedModelId: string;
  fromRef: string;
  toRef: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOptionalRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

export function toModelRef(providerId: string, modelId: string): string {
  return `${providerId}/${modelId}`;
}

function collectModelAliases(config: unknown, agentId?: string): Map<string, string> {
  const aliases = new Map<string, string>();

  const addModels = (models: unknown): void => {
    if (!isRecord(models)) return;
    for (const [rawRef, value] of Object.entries(models)) {
      if (!isRecord(value) || typeof value.alias !== "string") continue;
      const alias = value.alias.trim().toLowerCase();
      const modelRef = rawRef.trim();
      if (!alias || !modelRef || modelRef.endsWith("/*")) continue;
      aliases.set(alias, modelRef);

      const provider = modelRef.split("/", 1)[0]?.trim();
      if (provider) aliases.set(`${provider}/${alias}`.toLowerCase(), modelRef);
    }
  };

  const cfg = config as {
    agents?: {
      defaults?: { models?: unknown };
    };
  } | undefined;
  addModels(cfg?.agents?.defaults?.models);
  const normalizedAgentId = agentId?.trim().toLowerCase();
  if (normalizedAgentId) {
    const agent = listConfiguredAgentEntries(config).find(
      ({ id }) => id.toLowerCase() === normalizedAgentId,
    );
    addModels(agent?.entry.models);
  }
  return aliases;
}

function agentIdForReferencePath(config: unknown, path: string): string | undefined {
  const prefix = "agents.entries.";
  if (!path.startsWith(prefix)) return undefined;
  return listConfiguredAgentEntries(config)
    .map(({ id }) => id)
    .filter((id) => path.startsWith(`${prefix}${id}.`))
    .sort((left, right) => right.length - left.length)[0];
}

function visitModelRefScalar(
  container: unknown,
  field: string,
  path: string,
  visit: ModelReferenceVisitor,
): void {
  if (!isRecord(container)) return;
  const referencePath = `${path}.${field}`;
  visit({
    path: referencePath,
    read: () => {
      const value = container[field];
      return typeof value === "string" && value.trim() ? value.trim() : undefined;
    },
    write: (target) => {
      if (typeof container[field] !== "string") return false;
      container[field] = target;
      return true;
    },
  });
}

/** Model settings accept either a bare `provider/model` string or `{ primary, fallbacks[] }`. */
function visitModelRefSetting(
  container: unknown,
  field: string,
  basePath: string,
  visit: ModelReferenceVisitor,
): void {
  if (!isRecord(container)) return;
  const value = container[field];
  const path = `${basePath}.${field}`;
  if (typeof value === "string") {
    visitModelRefScalar(container, field, basePath, visit);
    return;
  }
  if (!isRecord(value)) return;
  visitModelRefScalar(value, "primary", path, visit);
  if (!Array.isArray(value.fallbacks)) return;
  const fallbacks = value.fallbacks;
  fallbacks.forEach((fallback, index) => {
    if (typeof fallback !== "string") return;
    visit({
      path: `${path}.fallbacks[${index}]`,
      read: () => {
        const current = fallbacks[index];
        return typeof current === "string" && current.trim() ? current.trim() : undefined;
      },
      write: (target) => {
        if (typeof fallbacks[index] !== "string") return false;
        fallbacks[index] = target;
        return true;
      },
    });
  });
}

function visitProviderModelReference(
  container: unknown,
  path: string,
  visit: ModelReferenceVisitor,
): void {
  if (!isRecord(container)) return;
  visit({
    path,
    read: () => {
      const provider = typeof container.provider === "string" ? container.provider.trim() : "";
      const model = typeof container.model === "string" ? container.model.trim() : "";
      return provider && model ? toModelRef(provider, model) : undefined;
    },
    write: (target) => {
      const separator = target.indexOf("/");
      if (
        separator <= 0 ||
        separator === target.length - 1 ||
        typeof container.provider !== "string" ||
        typeof container.model !== "string"
      ) {
        return false;
      }
      container.provider = target.slice(0, separator);
      container.model = target.slice(separator + 1);
      return true;
    },
  });
}

function visitAgentModelReferences(
  path: string,
  agent: Record<string, unknown>,
  includeEntrySelectors: boolean,
  visit: ModelReferenceVisitor,
): void {
  visitModelRefSetting(agent, "model", path, visit);
  visitModelRefScalar(agent, "utilityModel", path, visit);
  visitModelRefScalar(agent, "decisionModel", path, visit);
  visitModelRefSetting(agent, "imageModel", path, visit);
  visitModelRefSetting(agent, "voiceModel", path, visit);
  visitModelRefSetting(agent, "pdfModel", path, visit);

  const mediaModels = asOptionalRecord(agent.mediaModels);
  if (mediaModels) {
    for (const capability of ["image", "video", "music"] as const) {
      visitModelRefSetting(mediaModels, capability, `${path}.mediaModels`, visit);
    }
  }

  const cyberFailover = asOptionalRecord(asOptionalRecord(agent.embeddedAgent)?.cyberFailover);
  if (cyberFailover) {
    visitModelRefSetting(cyberFailover, "model", `${path}.embeddedAgent.cyberFailover`, visit);
  }

  visitModelRefSetting(asOptionalRecord(agent.heartbeat), "model", `${path}.heartbeat`, visit);
  visitModelRefSetting(asOptionalRecord(agent.subagents), "model", `${path}.subagents`, visit);

  const compaction = asOptionalRecord(agent.compaction);
  if (compaction) {
    visitModelRefSetting(compaction, "model", `${path}.compaction`, visit);
    visitModelRefSetting(
      asOptionalRecord(compaction.memoryFlush),
      "model",
      `${path}.compaction.memoryFlush`,
      visit,
    );
  }

  if (!includeEntrySelectors) return;
  const exec = asOptionalRecord(asOptionalRecord(agent.tools)?.exec);
  visitModelRefSetting(asOptionalRecord(exec?.reviewer), "model", `${path}.tools.exec.reviewer`, visit);
  visitModelRefSetting(asOptionalRecord(agent.tts), "summaryModel", `${path}.tts`, visit);
}

function visitDiscordVoiceModelReferences(
  path: string,
  voice: unknown,
  visit: ModelReferenceVisitor,
): void {
  const voiceConfig = asOptionalRecord(voice);
  if (!voiceConfig) return;
  visitModelRefSetting(voiceConfig, "model", path, visit);
  visitModelRefSetting(asOptionalRecord(voiceConfig.tts), "summaryModel", `${path}.tts`, visit);
}

/**
 * Visits model references outside the allowlist and model-entry collections,
 * which are reconciled separately by the apply workflow.
 */
function forEachExplicitModelReference(
  config: unknown,
  visit: ModelReferenceVisitor,
  includeRuntimeAgentProjection = false,
): void {
  if (!isRecord(config)) return;

  const tools = isRecord(config.tools) ? config.tools : undefined;
  if (tools) {
    const reviewer = asOptionalRecord(asOptionalRecord(tools.exec)?.reviewer);
    visitModelRefSetting(reviewer, "model", "tools.exec.reviewer", visit);

    if (isRecord(tools.media)) {
      for (const capability of ["image", "audio", "video"] as const) {
        visitModelRefScalar(
          asOptionalRecord(tools.media[capability]),
          "preferredModel",
          `tools.media.${capability}`,
          visit,
        );
      }
      if (Array.isArray(tools.media.models)) {
        tools.media.models.forEach((entry, index) => {
          visitProviderModelReference(entry, `tools.media.models[${index}].model`, visit);
        });
      }
    }
  }

  const agents = isRecord(config.agents) ? config.agents : undefined;
  const defaults = asOptionalRecord(agents?.defaults);
  if (defaults) visitAgentModelReferences("agents.defaults", defaults, false, visit);

  const agentEntries = includeRuntimeAgentProjection
    ? listConfiguredAgentEntries(config)
    : listAuthoredAgentEntries(config);
  for (const { id, entry } of agentEntries) {
    visitAgentModelReferences(`agents.entries.${id}`, entry, true, visit);
  }

  const tts = asOptionalRecord(config.tts);
  if (tts) visitModelRefSetting(tts, "summaryModel", "tts", visit);

  const hooks = isRecord(config.hooks) ? config.hooks : undefined;
  if (hooks) {
    if (isRecord(hooks.gmail)) visitModelRefScalar(hooks.gmail, "model", "hooks.gmail", visit);
    if (Array.isArray(hooks.mappings)) {
      hooks.mappings.forEach((mapping, index) => {
        if (isRecord(mapping)) visitModelRefScalar(mapping, "model", `hooks.mappings[${index}]`, visit);
      });
    }
  }

  const channels = isRecord(config.channels) ? config.channels : undefined;
  if (!channels) return;
  const modelByChannel = isRecord(channels.modelByChannel) ? channels.modelByChannel : undefined;
  if (modelByChannel) {
    for (const channelId of Object.keys(modelByChannel).sort((left, right) => left.localeCompare(right))) {
      const channelMap = modelByChannel[channelId];
      if (!isRecord(channelMap)) continue;
      for (const targetId of Object.keys(channelMap).sort((left, right) => left.localeCompare(right))) {
        visitModelRefSetting(channelMap, targetId, `channels.modelByChannel.${channelId}`, visit);
      }
    }
  }

  const discord = isRecord(channels.discord) ? channels.discord : undefined;
  if (!discord) return;
  visitDiscordVoiceModelReferences("channels.discord.voice", discord.voice, visit);
  if (isRecord(discord.accounts)) {
    for (const accountId of Object.keys(discord.accounts).sort((left, right) => left.localeCompare(right))) {
      visitDiscordVoiceModelReferences(
        `channels.discord.accounts.${accountId}.voice`,
        asOptionalRecord(discord.accounts[accountId])?.voice,
        visit,
      );
    }
  }
}

export function rewriteModelReferences(
  draft: unknown,
  fromRef: string,
  toRef: string,
): { changed: boolean; paths: string[] } {
  if (!isRecord(draft)) return { changed: false, paths: [] };
  const source = fromRef.trim();
  const target = toRef.trim();
  if (!source || !target || source === target) return { changed: false, paths: [] };

  const changed: string[] = [];
  forEachExplicitModelReference(draft, (reference) => {
    if (reference.read() !== source) return;
    if (reference.write(target)) changed.push(reference.path);
  });

  return { changed: changed.length > 0, paths: changed.sort((left, right) => left.localeCompare(right)) };
}

/**
 * Validates requested rewrites against the freshly computed replacement.
 * Sources must be protected models and destinations must survive in the same
 * provider. Two requested rewrites may not create a chain between protected
 * models because applying them sequentially would make the result order-based.
 */
export function validateReferenceRewrites(
  requested: readonly ReferenceRewrite[] | undefined,
  context: {
    providerId: string;
    protectedModels: readonly ProtectedModel[];
    finalModelIds: readonly string[];
    removedIds: readonly string[];
  },
): NormalizedReferenceRewrite[] {
  if (!requested || requested.length === 0) return [];

  const protectedIds = new Set(context.protectedModels.map((entry) => entry.modelId));
  const survivingIds = new Set(context.finalModelIds);
  const removedIds = new Set(context.removedIds);
  const providerPrefix = `${context.providerId}/`;
  const result: NormalizedReferenceRewrite[] = [];
  const seen = new Set<string>();

  for (const entry of requested) {
    const protectedModelId = entry.protectedModelId.trim();
    if (!protectedIds.has(protectedModelId)) {
      throw new Error(
        `引用改写目标 ${protectedModelId} 不在本次保留列表中，已取消写入。请重新预览。`,
      );
    }
    if (seen.has(protectedModelId)) continue;

    const targetRef = entry.targetRef.trim();
    if (!targetRef.startsWith(providerPrefix)) {
      throw new Error(
        `引用改写目标 ${targetRef} 不属于当前 Provider，已取消写入。请重新预览。`,
      );
    }
    const targetId = targetRef.slice(providerPrefix.length);
    if (!targetId) {
      throw new Error(
        `引用改写目标 ${targetRef} 无效，已取消写入。请重新预览。`,
      );
    }
    if (removedIds.has(targetId) || !survivingIds.has(targetId)) {
      throw new Error(
        `引用改写目标 ${targetRef} 也会被删除，已取消写入。请重新预览。`,
      );
    }

    seen.add(protectedModelId);
    result.push({
      protectedModelId,
      fromRef: `${context.providerId}/${protectedModelId}`,
      toRef: targetRef,
    });
  }

  const rewrittenProtectedIds = new Set(
    result.map((entry) => entry.protectedModelId),
  );
  for (const entry of result) {
    const targetId = entry.toRef.slice(providerPrefix.length);
    if (
      targetId !== entry.protectedModelId &&
      rewrittenProtectedIds.has(targetId)
    ) {
      throw new Error(
        `引用改写目标 ${entry.toRef} 也会在本次操作中被改写，已取消写入。请改为一个最终保留的模型。`,
      );
    }
  }
  return result;
}

/** Moves model metadata and allowlist references to a surviving model spelling. */
export function migrateModelRefEntries(
  draft: unknown,
  pairs: readonly ModelRefPair[],
  options: {
    targetAgents?: readonly string[];
    onAliasConflict?: "keep-target" | "error";
  } = {},
): { changed: boolean; paths: string[] } {
  const replacements = new Map<string, string>();
  for (const pair of pairs) {
    const from = pair.fromRef.trim();
    const to = pair.toRef.trim();
    if (!from || !to || from === to) continue;
    replacements.set(from, to);
  }
  if (replacements.size === 0) return { changed: false, paths: [] };

  const changed: string[] = [];
  const moveEntry = (container: unknown, basePath: string): void => {
    if (!isRecord(container)) return;
    for (const [from, to] of replacements) {
      if (!Object.prototype.hasOwnProperty.call(container, from)) continue;
      const moved = container[from];
      const existing = container[to];
      const movedAlias = isRecord(moved) && typeof moved.alias === "string" ? moved.alias.trim() : "";
      const existingAlias = isRecord(existing) && typeof existing.alias === "string"
        ? existing.alias.trim()
        : "";
      if (
        options.onAliasConflict === "error" &&
        movedAlias &&
        existingAlias &&
        movedAlias !== existingAlias
      ) {
        throw new Error(
          `Cannot move model entry ${from} to ${to}: both models define different aliases. Keep ${from} or choose another rewrite target.`,
        );
      }
      container[to] = isRecord(moved) && isRecord(existing)
        ? { ...moved, ...existing }
        : (existing ?? moved);
      delete container[from];
      changed.push(`${basePath}.${to}`);
    }
  };

  const rewriteAllowList = (container: unknown, field: string, basePath: string): void => {
    if (!isRecord(container)) return;
    const list = container[field];
    if (!Array.isArray(list)) return;
    const next: unknown[] = [];
    const seen = new Set<string>();
    let touched = false;
    for (const item of list) {
      if (typeof item !== "string") {
        next.push(item);
        continue;
      }
      const trimmed = item.trim();
      const mapped = replacements.get(trimmed) ?? trimmed;
      if (mapped !== trimmed) touched = true;
      if (seen.has(mapped)) {
        touched = true;
        continue;
      }
      seen.add(mapped);
      next.push(mapped);
    }
    if (!touched) return;
    container[field] = next;
    changed.push(`${basePath}.${field}`);
  };

  if (!isRecord(draft) || !isRecord(draft.agents)) return { changed: false, paths: [] };
  const agents = draft.agents;
  const defaults = asOptionalRecord(agents.defaults);
  if (defaults) {
    moveEntry(defaults.models, "agents.defaults.models");
    rewriteAllowList(defaults.modelPolicy, "allow", "agents.defaults.modelPolicy");
  }

  const requestedAgents = (options.targetAgents ?? []).map((agentId) => agentId.trim()).filter(Boolean);
  const agentScope = requestedAgents.length > 0 ? new Set(requestedAgents) : null;
  const migrateAgent = (entry: unknown, basePath: string): void => {
    const agent = asOptionalRecord(entry);
    if (!agent) return;
    moveEntry(agent.models, `${basePath}.models`);
    rewriteAllowList(agent.modelPolicy, "allow", `${basePath}.modelPolicy`);
  };

  for (const { id, entry } of listAuthoredAgentEntries(draft)) {
    if (agentScope && !agentScope.has(id)) continue;
    migrateAgent(entry, `agents.entries.${id}`);
  }

  return { changed: changed.length > 0, paths: changed.sort((left, right) => left.localeCompare(right)) };
}

export function collectModelReferenceUsages(
  config: unknown,
  providerId: string,
  modelIds: readonly string[],
): ProtectedModel[] {
  const targets = new Map<string, ProtectedModel>();
  for (const modelId of modelIds) {
    const trimmed = modelId.trim();
    if (!trimmed) continue;
    const ref = toModelRef(providerId, trimmed);
    if (!targets.has(ref)) targets.set(ref, { modelId: trimmed, ref, references: [] });
  }
  if (targets.size === 0) return [];

  forEachExplicitModelReference(config, (reference) => {
    const ref = reference.read();
    if (!ref) return;
    const aliases = collectModelAliases(config, agentIdForReferencePath(config, reference.path));
    const usage = targets.get(ref) ?? targets.get(aliases.get(ref.toLowerCase()) ?? "");
    if (!usage) return;
    if (!usage.references.includes(reference.path)) usage.references.push(reference.path);
  }, true);

  const usages = [...targets.values()].filter((usage) => usage.references.length > 0);
  for (const usage of usages) usage.references.sort((left, right) => left.localeCompare(right));
  return usages.sort((left, right) => left.modelId.localeCompare(right.modelId));
}

export function applyModelReferenceProtection<T extends { id: string }>({
  existing,
  merged,
  providerId,
  config,
}: {
  existing: readonly T[];
  merged: readonly T[];
  providerId: string;
  config: unknown;
}): { models: T[]; protectedModels: ProtectedModel[] } {
  const mergedIds = new Set(merged.map((model) => model.id));
  const pendingIds: string[] = [];
  const seen = new Set<string>();
  for (const model of existing) {
    if (mergedIds.has(model.id) || seen.has(model.id)) continue;
    seen.add(model.id);
    pendingIds.push(model.id);
  }

  const protectedModels = collectModelReferenceUsages(config, providerId, pendingIds);
  if (protectedModels.length === 0) return { models: [...merged], protectedModels };

  const protectedIds = new Set(protectedModels.map((entry) => entry.modelId));
  const models = [...merged];
  const restored = new Set<string>();
  for (const model of existing) {
    if (!protectedIds.has(model.id) || restored.has(model.id)) continue;
    restored.add(model.id);
    models.push(model);
  }
  return { models, protectedModels };
}

export function collectCaseVariantRelations(
  removedIds: readonly string[],
  survivingIds: readonly string[],
): { removedId: string; survivingModelId: string }[] {
  const byLowerId = new Map<string, string[]>();
  for (const id of survivingIds) {
    const key = id.toLowerCase();
    const bucket = byLowerId.get(key);
    if (bucket) bucket.push(id);
    else byLowerId.set(key, [id]);
  }

  const relations: { removedId: string; survivingModelId: string }[] = [];
  for (const removedId of removedIds) {
    const bucket = byLowerId.get(removedId.toLowerCase());
    if (!bucket) continue;
    const match = bucket.find((id) => id !== removedId);
    if (match) relations.push({ removedId, survivingModelId: match });
  }
  return relations.sort((left, right) => left.removedId.localeCompare(right.removedId));
}

export function resolveDefaultModelRef(config: unknown): string | undefined {
  if (!isRecord(config)) return undefined;
  const agents = isRecord(config.agents) ? config.agents : undefined;
  if (!agents) return undefined;

  const readPrimary = (agent: unknown): string | undefined => {
    if (!isRecord(agent)) return undefined;
    const model = agent.model;
    if (typeof model === "string") return model.trim() || undefined;
    if (!isRecord(model) || typeof model.primary !== "string") return undefined;
    return model.primary.trim() || undefined;
  };

  const defaults = asOptionalRecord(agents.defaults);
  const defaultPrimary = readPrimary(defaults);
  const resolveAlias = (ref: string, agentId?: string): string =>
    collectModelAliases(config, agentId).get(ref.toLowerCase()) ?? ref;
  if (defaultPrimary) return resolveAlias(defaultPrimary);

  for (const { id, entry } of listConfiguredAgentEntries(config)) {
    const primary = readPrimary(entry);
    if (primary) return resolveAlias(primary, id);
  }
  return undefined;
}
