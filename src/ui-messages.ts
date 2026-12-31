import {
  MODEL_FETCH_ERROR_CODES,
  MODEL_FETCH_OPERATION_ERROR_MESSAGES,
  type LocalizedModelFetchErrorCode,
} from "./operation-errors.js";
import type { ModelCostField, ModelSpecField } from "./model-catalog.js";

export type InterfaceLanguage = "zh" | "en";

export type InterfaceMessages = {
  eyebrow: string;
  subhead: string;
  provider: string;
  chooseProvider: string;
  connecting: string;
  connected: string;
  waitingConnection: string;
  retry: string;
  summaryLabel: string;
  remote: string;
  selected: string;
  configured: string;
  changes: string;
  changeTitle: string;
  changeAdded: string;
  changeUpdated: string;
  changeRemoved: string;
  changeProtected: string;
  changeEmpty: string;
  changeUpdatedFields: (fields: ModelSpecField[]) => string;
  specFieldLabel: (field: ModelSpecField) => string;
  costFieldLabel: (field: ModelCostField) => string;
  notFetched: string;
  recent: string;
  justNow: string;
  minutesAgo: (count: number) => string;
  hoursAgo: (count: number) => string;
  daysAgo: (count: number) => string;
  addedShort: string;
  removedShort: string;
  fetchModels: string;
  fetchingModels: string;
  strategyTitle: string;
  strategyCopy: string;
  saveStrategy: string;
  includeRegex: string;
  excludeRegex: string;
  includePlaceholder: string;
  excludePlaceholder: string;
  includeNote: string;
  excludeNote: string;
  includeError: (message: string) => string;
  excludeError: (message: string) => string;
  whitelist: string;
  whitelistEmpty: string;
  removeWhitelist: (id: string) => string;
  replaceTitle: string;
  replaceCopy: string;
  overrideAgents: string;
  noAgents: string;
  overrideAgent: (id: string) => string;
  noAllowlist: string;
  modelsTitle: string;
  modelsCopy: string;
  searchLabel: string;
  searchPlaceholder: string;
  tableWhitelist: string;
  tableModelId: string;
  tableModelName: string;
  tableContext: string;
  tableResult: string;
  configuredOnly: (name: string) => string;
  noMatches: string;
  waitForRegex: string;
  referenceProtected: string;
  referenceProtectedTitle: (paths: string[]) => string;
  willDelete: string;
  pendingAdd: string;
  pendingSpecUpdate: string;
  notConfigured: string;
  whitelistBadge: string;
  selectedBadge: string;
  unselected: string;
  configuredBadge: string;
  addToWhitelist: (id: string) => string;
  readingProvider: string;
  noProviders: string;
  fixRegex: string;
  unsavedStrategy: string;
  savedStrategy: string;
  applyingModels: string;
  planningModels: string;
  applyStrategy: string;
  deleteTitle: (count: number) => string;
  deleteDescriptionBase: string;
  deleteDescriptionProvider: (provider: string) => string;
  confirmRemove: string;
  cancel: string;
  confirmApply: string;
  confirmReview: string;
  protectedReviewTitle: (count: number) => string;
  protectedReviewDescription: (provider: string) => string;
  protectedReviewPrompt: string;
  savedNotice: (provider: string) => string;
  dismissNotice: string;
  referenceNote: (count: number) => string;
  referenceRewriteLabel: string;
  referenceRewriteDefault: string;
  referenceRewriteKeep: string;
  referenceRewriteHint: (target: string) => string;
  caseVariantNote: (other: string) => string;
  sessionNote: (count: number) => string;
  applyNotice: (
    count: number,
    provider: string,
    added: number,
    updated: number,
    removed: number,
    suffix: string,
  ) => string;
  syncedAgents: (agents: string[]) => string;
  targetAgentsNotUpdated: string;
  protectedCount: (count: number) => string;
  resetSessions: (count: number) => string;
};

const ENGLISH_MESSAGES: InterfaceMessages = {
  eyebrow: "Model discovery and filtering",
  subhead:
    "Fetch remote models, save an independent strategy per Provider, then write the confirmed model list into OpenClaw config.",
  provider: "Current provider",
  chooseProvider: "Choose provider",
  connecting: "Connecting",
  connected: "Control UI connected",
  waitingConnection: "Waiting for Gateway connection",
  retry: "Retry",
  summaryLabel: "Model summary",
  remote: "Remote",
  selected: "Selected",
  configured: "Configured",
  changes: "Changes",
  changeTitle: "Pending changes",
  changeAdded: "Add",
  changeUpdated: "Update spec",
  changeRemoved: "Remove",
  changeProtected: "Retain by reference",
  changeEmpty: "No model changes",
  changeUpdatedFields: (fields) => `Updated: ${fields.map((field) => EN_SPEC_FIELDS[field]).join(", ")}`,
  specFieldLabel: (field) => EN_SPEC_FIELDS[field],
  costFieldLabel: (field) => EN_COST_FIELDS[field],
  notFetched: "Not fetched",
  recent: "Recently fetched",
  justNow: "Fetched just now",
  minutesAgo: (count) => `Fetched ${count} minutes ago`,
  hoursAgo: (count) => `Fetched ${count} hours ago`,
  daysAgo: (count) => `Fetched ${count} days ago`,
  addedShort: "added",
  removedShort: "removed",
  fetchModels: "Fetch remote models",
  fetchingModels: "Fetching...",
  strategyTitle: "Filter strategy",
  strategyCopy:
    "Strategies are saved independently per Provider. Manually selected models enter the whitelist and override regex exclusions; you can also choose which agent model allowlists to sync. Regex results update while you type.",
  saveStrategy: "Save strategy",
  includeRegex: "Include regex",
  excludeRegex: "Exclude regex",
  includePlaceholder: "For example, ^(openai|anthropic)/",
  excludePlaceholder: "For example, (embed|rerank)",
  includeNote:
    "Leave empty for no include restriction; if the whitelist is also empty, all models are selected.",
  excludeNote: "Whitelisted models are never excluded.",
  includeError: (message) => `Invalid include regex: ${message}`,
  excludeError: (message) => `Invalid exclude regex: ${message}`,
  whitelist: "Whitelist",
  whitelistEmpty: "No manually selected models",
  removeWhitelist: (id) => `Remove ${id} from the whitelist`,
  replaceTitle: "Replaces the provider model list by default",
  replaceCopy:
    "Applying removes unselected existing models; models still referenced by utility, media, voice, PDF, embedded-agent or hooks config are retained automatically. The remote list is fetched again before writing, and every confirmed deletion is rechecked.",
  overrideAgents: "Override agents",
  noAgents: "No configurable agents detected",
  overrideAgent: (id) => `Override agent ${id} model allowlist`,
  noAllowlist: " (no allowlist configured)",
  modelsTitle: "Model list",
  modelsCopy:
    "Selecting a model adds it to the whitelist; deselecting only removes the whitelist entry and does not change the regex strategy.",
  searchLabel: "Search models",
  searchPlaceholder: "Search model ID or name",
  tableWhitelist: "Whitelist",
  tableModelId: "Model ID",
  tableModelName: "Name",
  tableContext: "Context",
  tableResult: "Strategy / config status",
  configuredOnly: (name) => `${name} (configured; not returned remotely)`,
  noMatches: "No matching models",
  waitForRegex: "Waiting for a valid regex",
  referenceProtected: "Reference protected",
  referenceProtectedTitle: (paths) =>
    `Retained because these config paths still reference it: ${paths.join(", ")}`,
  willDelete: "Will remove",
  pendingAdd: "Pending add",
  pendingSpecUpdate: "Spec update pending",
  notConfigured: "Not configured",
  whitelistBadge: "Whitelist",
  selectedBadge: "Strategy selected",
  unselected: "Unselected",
  configuredBadge: "Configured",
  addToWhitelist: (id) => `Add ${id} to the whitelist`,
  readingProvider: "Reading provider configuration",
  noProviders: "No configurable providers found",
  fixRegex: "Fix the regex before saving or applying",
  unsavedStrategy: "Unsaved strategy; save it before applying",
  savedStrategy: "Strategy saved; applying fetches remote models again and validates deletions",
  applyingModels: "Applying...",
  planningModels: "Fetching latest specs...",
  applyStrategy: "Apply strategy to config",
  deleteTitle: (count) => `Confirm deleting ${count} models`,
  deleteDescriptionBase: "Applying replaces this provider's model list.",
  deleteDescriptionProvider: (provider) =>
    `After applying, these models in ${provider} will be removed from configuration.`,
  confirmRemove: "Confirm the models to remove:",
  cancel: "Cancel",
  confirmApply: "Confirm apply and delete",
  confirmReview: "Confirm apply",
  protectedReviewTitle: (count) =>
    `Review ${count} reference-protected models`,
  protectedReviewDescription: (provider) =>
    `These models in ${provider} are retained only because other configuration references them. Choose a rewrite target or keep each model before applying.`,
  protectedReviewPrompt: "Review the handling for each protected model:",
  savedNotice: (provider) => `Filter strategy for ${provider} saved`,
  dismissNotice: "Dismiss notification",
  referenceNote: (count) =>
    `These ${count} models remain in the list because other configuration references them:`,
  referenceRewriteLabel: "Replace references with",
  referenceRewriteDefault: "Default model",
  referenceRewriteKeep: "Keep this model",
  referenceRewriteHint: (target) =>
    `References to this model will be rewritten to ${target}.`,
  caseVariantNote: (other) =>
    `Same model as ${other}, differing only in letter case.`,
  sessionNote: (count) =>
    `Affected sessions: the following ${count} sessions will fall back to the default model after applying.`,
  applyNotice: (count, provider, added, updated, removed, suffix) =>
    `Wrote ${count} models to ${provider}, added ${added}, updated ${updated}, removed ${removed}${suffix}`,
  syncedAgents: (agents) => `; synced agents: ${agents.join(", ")}`,
  targetAgentsNotUpdated: "; target agents were not updated (they may have no allowlist)",
  protectedCount: (count) => `; reference protection retained ${count} models`,
  resetSessions: (count) => `; reset ${count} sessions to the default model`,
};

const EN_SPEC_FIELDS: Record<ModelSpecField, string> = {
  name: "name",
  reasoning: "reasoning",
  input: "modalities",
  cost: "pricing",
  contextWindow: "context window",
  maxTokens: "max output",
};

const EN_COST_FIELDS: Record<ModelCostField, string> = {
  input: "input price",
  output: "output price",
  cacheRead: "cache-read price",
  cacheWrite: "cache-write price",
};

const CHINESE_MESSAGES: InterfaceMessages = {
  eyebrow: "模型发现与筛选",
  subhead:
    "获取远端模型，按 Provider 独立保存筛选策略，再把筛选后的模型列表写入 OpenClaw 配置。",
  provider: "当前 Provider",
  chooseProvider: "选择 Provider",
  connecting: "正在连接",
  connected: "Control UI 已连接",
  waitingConnection: "等待 Gateway 连接",
  retry: "重试",
  summaryLabel: "模型统计",
  remote: "远端",
  selected: "已选",
  configured: "已配置",
  changes: "变更",
  changeTitle: "本次模型变化",
  changeAdded: "新增",
  changeUpdated: "规格更新",
  changeRemoved: "将移除",
  changeProtected: "引用保留",
  changeEmpty: "没有模型变化",
  changeUpdatedFields: (fields) => `更新字段：${fields.map((field) => ZH_SPEC_FIELDS[field]).join("、")}`,
  specFieldLabel: (field) => ZH_SPEC_FIELDS[field],
  costFieldLabel: (field) => ZH_COST_FIELDS[field],
  notFetched: "尚未获取",
  recent: "最近获取",
  justNow: "刚刚获取",
  minutesAgo: (count) => `${count} 分钟前`,
  hoursAgo: (count) => `${count} 小时前`,
  daysAgo: (count) => `${count} 天前`,
  addedShort: "新增",
  removedShort: "删除",
  fetchModels: "获取远端模型",
  fetchingModels: "正在获取...",
  strategyTitle: "筛选策略",
  strategyCopy:
    "策略按 Provider 独立保存。手动勾选会进入白名单，并覆盖正则排除结果；可指定同步到哪些 Agent 的模型 allowlist；正则结果会随输入实时更新。",
  saveStrategy: "保存策略",
  includeRegex: "包含正则",
  excludeRegex: "排除正则",
  includePlaceholder: "例如 ^(openai|anthropic)/",
  excludePlaceholder: "例如 (embed|rerank)",
  includeNote: "留空时不按正则限制；若白名单也为空则选择全部模型。",
  excludeNote: "白名单中的模型不会被排除。",
  includeError: (message) => `包含正则格式错误：${message}`,
  excludeError: (message) => `排除正则格式错误：${message}`,
  whitelist: "白名单",
  whitelistEmpty: "尚未选择手动白名单模型",
  removeWhitelist: (id) => `从白名单移除 ${id}`,
  replaceTitle: "默认替换 Provider 模型列表",
  replaceCopy:
    "应用时会移除未选中的已有模型；仍被 utility、媒体、voice、pdf、embeddedAgent 或 hooks 等配置引用的模型会自动保留。写入前会重新获取远端列表并校验变化。",
  overrideAgents: "覆盖 Agent",
  noAgents: "未检测到可配置的 Agent",
  overrideAgent: (id) => `覆盖 Agent ${id} 的模型 allowlist`,
  noAllowlist: "（未配置 allowlist）",
  modelsTitle: "模型列表",
  modelsCopy: "勾选模型会写入白名单；取消勾选只移除白名单，不改变正则策略。",
  searchLabel: "搜索模型",
  searchPlaceholder: "搜索模型 ID 或名称",
  tableWhitelist: "白名单",
  tableModelId: "模型 ID",
  tableModelName: "名称",
  tableContext: "上下文",
  tableResult: "策略 / 配置状态",
  configuredOnly: (name) => `${name}（配置中，远端未返回）`,
  noMatches: "没有匹配的模型",
  waitForRegex: "等待修正正则",
  referenceProtected: "引用保护",
  referenceProtectedTitle: (paths) => `仍被以下配置引用，已保留：${paths.join("、")}`,
  willDelete: "将移除",
  pendingAdd: "待添加",
  pendingSpecUpdate: "规格待更新",
  notConfigured: "未配置",
  whitelistBadge: "白名单",
  selectedBadge: "策略选中",
  unselected: "未选中",
  configuredBadge: "已配置",
  addToWhitelist: (id) => `将 ${id} 加入白名单`,
  readingProvider: "正在读取 Provider 配置",
  noProviders: "尚未配置任何可用的 Provider",
  fixRegex: "请修正正则表达式后再保存或应用",
  unsavedStrategy: "有未保存的筛选策略，保存后才能应用",
  savedStrategy: "策略已保存；应用时会重新获取远端模型并校验删除项",
  applyingModels: "正在应用...",
  planningModels: "正在获取最新规格...",
  applyStrategy: "应用策略到配置",
  deleteTitle: (count) => `确认删除 ${count} 个模型`,
  deleteDescriptionBase: "应用后会替换当前 Provider 的模型列表。",
  deleteDescriptionProvider: (provider) => `应用后，${provider} 配置中的以下模型将被移除。`,
  confirmRemove: "请确认要移除的模型：",
  cancel: "取消",
  confirmApply: "确认应用并删除",
  confirmReview: "确认应用",
  protectedReviewTitle: (count) => `确认处理 ${count} 个受引用保护的模型`,
  protectedReviewDescription: (provider) =>
    `${provider} 中的这些模型仅因其他配置引用而保留。应用前请为每个模型选择引用改写目标或保留该模型。`,
  protectedReviewPrompt: "请确认每个受保护模型的处理方式：",
  savedNotice: (provider) => `${provider} 的筛选策略已保存`,
  dismissNotice: "关闭通知",
  referenceNote: (count) => `以下 ${count} 个模型仍被配置引用，将保留在列表中：`,
  referenceRewriteLabel: "改写引用为",
  referenceRewriteDefault: "默认模型",
  referenceRewriteKeep: "保留该模型",
  referenceRewriteHint: (target) => `对该模型的引用将改写为 ${target}。`,
  caseVariantNote: (other) => `与 ${other} 是同一个模型，仅大小写不同。`,
  sessionNote: (count) => `受影响会话：应用后以下 ${count} 个会话会回落到默认模型。`,
  applyNotice: (count, provider, added, updated, removed, suffix) =>
    `已将 ${count} 个模型写入 ${provider}，新增 ${added}，更新 ${updated}，删除 ${removed}${suffix}`,
  syncedAgents: (agents) => `；同步 Agent：${agents.join(", ")}`,
  targetAgentsNotUpdated: "；目标 Agent 未更新（可能未配置 allowlist）",
  protectedCount: (count) => `；引用保护保留 ${count} 个模型`,
  resetSessions: (count) => `；已回落 ${count} 个会话到默认模型`,
};

const ZH_SPEC_FIELDS: Record<ModelSpecField, string> = {
  name: "名称",
  reasoning: "推理能力",
  input: "输入模态",
  cost: "价格",
  contextWindow: "上下文",
  maxTokens: "最大输出",
};

const ZH_COST_FIELDS: Record<ModelCostField, string> = {
  input: "输入价格",
  output: "输出价格",
  cacheRead: "缓存读取价格",
  cacheWrite: "缓存写入价格",
};

export function messagesFor(language: InterfaceLanguage): InterfaceMessages {
  return language === "en" ? ENGLISH_MESSAGES : CHINESE_MESSAGES;
}
export function interfaceLanguage(locale: string | undefined): InterfaceLanguage {
  return locale?.toLowerCase().startsWith("zh") ? "zh" : "en";
}

const OPERATION_ERROR_MESSAGES: Readonly<Record<LocalizedModelFetchErrorCode,
  Readonly<Record<InterfaceLanguage, string>>>> = {
  [MODEL_FETCH_ERROR_CODES.staleConfirmation]: {
    zh: MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.staleConfirmation],
    en: "The model list or filter strategy changed. The write was canceled; retry apply.",
  },
  [MODEL_FETCH_ERROR_CODES.removalsMismatch]: {
    zh: MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.removalsMismatch],
    en: "The model removal set changed. The write was canceled; retry apply.",
  },
  [MODEL_FETCH_ERROR_CODES.providerChanged]: {
    zh: MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.providerChanged],
    en: "Provider configuration changed. The write was canceled; retry apply.",
  },
  [MODEL_FETCH_ERROR_CODES.strategyChanged]: {
    zh: MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.strategyChanged],
    en: "Provider filter strategy changed. The write was canceled; retry apply.",
  },
  [MODEL_FETCH_ERROR_CODES.referencesChanged]: {
    zh: MODEL_FETCH_OPERATION_ERROR_MESSAGES[MODEL_FETCH_ERROR_CODES.referencesChanged],
    en: "Model references changed. The write was canceled; retry apply.",
  },
};

export function translateBackendError(error: unknown, language: InterfaceLanguage): string {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof error === "object" && error !== null && "code" in error &&
    typeof error.code === "string" ? error.code : undefined;
  if (code && code in OPERATION_ERROR_MESSAGES) {
    return OPERATION_ERROR_MESSAGES[code as LocalizedModelFetchErrorCode][language];
  }
  return message;
}
