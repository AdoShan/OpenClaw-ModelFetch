import type { ControlUiView, ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import { normalizeTargetAgentIds } from "./agent-targets.js";
import { evaluateModelFilter } from "./filter-policy.js";
import { createModelFetchFeatureClient } from "./feature-client.js";
import { interfaceLanguage, messagesFor, translateBackendError } from "./ui-messages.js";
import type { InterfaceLanguage, InterfaceMessages } from "./ui-messages.js";
import type { ModelCostField, ModelSpecField } from "./model-catalog.js";
import type {
  ApplyPlan,
  ApplyStrategyOutput,
  AgentSummary,
  CaseVariant,
  FetchModelsOutput,
  ModelFilterConfig,
  ModelView,
  PreviewApplyOutput,
  ProviderSummary,
  ProtectedModel,
} from "./schemas.js";

type ModelRow = ModelView & {
  remote: boolean;
};

type DraftState = {
  filter: ModelFilterConfig;
  targetAgents: string[];
  dirty: boolean;
};

type RemoteState = {
  models: ModelView[];
  fetchedAt: string;
};

export type ModelFilterAnalysis = {
  selected: Set<string>;
  error: string;
};

export type ModelChanges = {
  selected: Set<string>;
  addedIds: string[];
  updatedIds: string[];
  removedIds: string[];
  protectedIds: string[];
};

const PAGE_MARKUP = `
  <div class="mf-page">
    <header class="mf-header">
      <div class="mf-heading">
        <p class="mf-eyebrow" data-i18n="eyebrow">模型发现与筛选</p>
        <h1 class="mf-title">Model Fetch</h1>
        <p class="mf-subhead" data-i18n="subhead">获取远端模型，按 Provider 独立保存筛选策略，再把确认后的模型列表写入 OpenClaw 配置。</p>
      </div>
      <div class="mf-provider-area">
        <label class="mf-provider-picker">
          <span data-i18n="provider">当前 Provider</span>
          <select class="mf-select" data-ref="providerSelect" disabled></select>
        </label>
        <span class="mf-connection" data-ref="connection">
          <span class="mf-connection-dot"></span>
          <span data-ref="connectionText">正在连接</span>
        </span>
        <code class="mf-config-path" data-ref="configPath">models.providers.&lt;providerId&gt;.models</code>
      </div>
    </header>

    <div class="mf-error" data-ref="error" role="alert" hidden>
      <span data-ref="errorText"></span>
      <button class="mf-button is-small" data-ref="retry" type="button" data-i18n="retry">重试</button>
    </div>

    <section class="mf-summary">
      <div class="mf-stat">
        <span class="mf-stat-label" data-i18n="remote">远端</span>
        <strong class="mf-stat-value" data-ref="remoteCount">0</strong>
        <small class="mf-stat-note" data-ref="fetchAge"></small>
      </div>
      <div class="mf-stat">
        <span class="mf-stat-label" data-i18n="selected">已选</span>
        <strong class="mf-stat-value" data-ref="selectedCount">0</strong>
        <small class="mf-stat-note" data-i18n="strategyTitle">正则与白名单</small>
      </div>
      <div class="mf-stat">
        <span class="mf-stat-label" data-i18n="configured">已配置</span>
        <strong class="mf-stat-value" data-ref="configuredCount">0</strong>
        <small class="mf-stat-note" data-i18n="provider">当前 Provider</small>
      </div>
      <div class="mf-summary-action">
        <button class="mf-button is-small" data-ref="fetchButton" type="button" disabled data-i18n="fetchModels">获取远端模型</button>
      </div>
    </section>

    <section class="mf-panel" aria-labelledby="mf-strategy-title">
      <div class="mf-panel-head">
        <div>
          <h2 class="mf-panel-title" id="mf-strategy-title" data-i18n="strategyTitle">筛选策略</h2>
          <p class="mf-panel-copy" data-i18n="strategyCopy">策略按 Provider 独立保存。手动勾选会进入白名单，并覆盖正则排除结果；可指定同步到哪些 Agent 的模型 allowlist；正则结果会随输入实时更新。</p>
        </div>
        <div class="mf-panel-actions">
          <button class="mf-button is-small" data-ref="saveButton" type="button" disabled data-i18n="saveStrategy">保存策略</button>
        </div>
      </div>

      <div class="mf-filter-grid">
        <label class="mf-field">
          <span class="mf-field-label"><span data-i18n="includeRegex">包含正则</span> <code>includeRegex</code></span>
          <input class="mf-input" data-ref="includeRegex" type="text" spellcheck="false" placeholder="例如 ^(openai|anthropic)/" data-i18n-placeholder="includePlaceholder">
          <span class="mf-field-note" data-ref="includeNote">留空时不按正则限制；若白名单也为空则选择全部模型。</span>
        </label>
        <label class="mf-field">
          <span class="mf-field-label"><span data-i18n="excludeRegex">排除正则</span> <code>excludeRegex</code></span>
          <input class="mf-input" data-ref="excludeRegex" type="text" spellcheck="false" placeholder="例如 (embed|rerank)" data-i18n-placeholder="excludePlaceholder">
          <span class="mf-field-note" data-ref="excludeNote">白名单中的模型不会被排除。</span>
        </label>
      </div>

      <div class="mf-filter-lower">
        <div>
          <div class="mf-section-label">
            <span data-i18n="whitelist">白名单</span>
            <span class="mf-count" data-ref="whitelistCount">0</span>
          </div>
          <div class="mf-chip-box" data-ref="whitelistBox"></div>
        </div>
        <div class="mf-replace-note">
          <div>
            <strong data-i18n="replaceTitle">默认替换 Provider 模型列表</strong>
            <span data-i18n="replaceCopy">应用时会删除未选中的已有模型；仍被 utility、媒体、voice、pdf、embeddedAgent 或 hooks 等配置引用的模型会自动保留。写入前会重新获取远端列表，并逐项校验确认的删除模型。</span>
          </div>
        </div>
        <div>
          <div class="mf-section-label">
            <span data-i18n="overrideAgents">覆盖 Agent</span>
            <span class="mf-count" data-ref="agentTargetCount">0</span>
          </div>
          <div class="mf-agent-box" data-ref="agentTargets"></div>
        </div>
      </div>
    </section>

    <section class="mf-change-panel" aria-labelledby="mf-changes-title">
      <div class="mf-change-head">
        <h2 class="mf-panel-title" id="mf-changes-title" data-i18n="changeTitle">本次模型变化</h2>
        <span class="mf-change-live" aria-live="polite" data-ref="changeCount">0</span>
      </div>
      <div class="mf-change-summary">
        <span><strong data-ref="addedCount">0</strong><small data-i18n="changeAdded">新增</small></span>
        <span><strong data-ref="updatedCount">0</strong><small data-i18n="changeUpdated">规格更新</small></span>
        <span><strong data-ref="removedCount">0</strong><small data-i18n="changeRemoved">将移除</small></span>
        <span><strong data-ref="protectedCount">0</strong><small data-i18n="changeProtected">引用保留</small></span>
      </div>
      <div class="mf-change-list" data-ref="changeList"></div>
    </section>

    <section class="mf-panel" aria-labelledby="mf-models-title">
      <div class="mf-panel-head">
        <div>
          <h2 class="mf-panel-title" id="mf-models-title" data-i18n="modelsTitle">模型列表</h2>
          <p class="mf-panel-copy" data-i18n="modelsCopy">勾选模型会写入白名单；取消勾选只移除白名单，不改变正则策略。</p>
        </div>
        <label class="mf-search-wrap">
          <span class="mf-visually-hidden" data-i18n="searchLabel">搜索模型</span>
          <span class="mf-search-icon" aria-hidden="true"></span>
          <input class="mf-search" data-ref="search" type="search" placeholder="搜索模型 ID 或名称" data-i18n-placeholder="searchPlaceholder">
        </label>
      </div>
      <div class="mf-table-wrap">
        <table class="mf-table">
          <thead>
            <tr>
              <th class="mf-check-cell" data-i18n="tableWhitelist">白名单</th>
              <th data-i18n="tableModelId">模型 ID</th>
              <th data-i18n="tableModelName">名称</th>
              <th data-i18n="tableContext">上下文</th>
              <th data-i18n="tableResult">策略 / 配置状态</th>
            </tr>
          </thead>
          <tbody data-ref="modelRows"></tbody>
        </table>
      </div>
      <div class="mf-empty" data-ref="empty" hidden></div>
    </section>

    <footer class="mf-action-bar">
      <div class="mf-save-state" data-ref="saveState"></div>
      <div class="mf-actions">
        <button class="mf-button" data-ref="footerSaveButton" type="button" disabled data-i18n="saveStrategy">保存策略</button>
        <button class="mf-button is-primary" data-ref="applyButton" type="button" disabled data-i18n="applyStrategy">应用策略到配置</button>
      </div>
    </footer>

  </div>
`;

const TOAST_DURATION_MS = 4_000;

const TOAST_MARKUP = `
  <span class="mf-toast-icon" aria-hidden="true">✓</span>
  <span class="mf-toast-message"></span>
  <button class="mf-toast-close" type="button">×</button>
`;

function cloneFilter(filter: ModelFilterConfig): ModelFilterConfig {
  return {
    includeRegex: filter.includeRegex,
    excludeRegex: filter.excludeRegex,
    manualIds: [...(filter.manualIds ?? [])],
    replace: true,
  };
}

function manualIds(filter: ModelFilterConfig): Set<string> {
  return new Set(
    (filter.manualIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0),
  );
}

export function analyzeModelFilter(
  models: readonly ModelView[],
  filter: ModelFilterConfig,
  language: InterfaceLanguage = "zh",
): ModelFilterAnalysis {
  const evaluation = evaluateModelFilter(models, filter);
  if (evaluation.error) {
    const message = evaluation.error.field === "includeRegex"
      ? messagesFor(language).includeError(evaluation.error.message)
      : messagesFor(language).excludeError(evaluation.error.message);
    return { selected: new Set(), error: message };
  }
  return {
    selected: new Set(evaluation.selected.map((model) => model.id)),
    error: "",
  };
}

export function computeModelChanges(
  models: readonly ModelView[],
  configured: readonly ModelView[],
  filter: ModelFilterConfig,
  language: InterfaceLanguage = "zh",
  protectedModelIds: readonly string[] = [],
): ModelChanges {
  const analysis = analyzeModelFilter(models, filter, language);
  if (analysis.error) {
    return {
      selected: new Set(),
      addedIds: [],
      updatedIds: [],
      removedIds: [],
      protectedIds: [],
    };
  }
  const configuredIds = configured.map((model) => model.id);
  const configuredSet = new Set(configuredIds);
  const finalSelected = new Set(analysis.selected);
  for (const id of manualIds(filter)) {
    if (configuredSet.has(id)) finalSelected.add(id);
  }

  const remoteById = new Map(models.map((model) => [model.id, model]));
  const configuredById = new Map(configured.map((model) => [model.id, model]));
  const updatedIds = [...analysis.selected].filter((id) => {
    const remote = remoteById.get(id);
    const current = configuredById.get(id);
    return Boolean(remote && current && changedSpecFields(remote, current).length > 0);
  });
  const removalCandidates = configuredIds.filter((id) => !finalSelected.has(id));
  const protectedSet = new Set(protectedModelIds);
  const protectedIds = removalCandidates.filter((id) => protectedSet.has(id));

  return {
    selected: finalSelected,
    addedIds: [...analysis.selected].filter((id) => !configuredSet.has(id)),
    updatedIds,
    removedIds: removalCandidates.filter((id) => !protectedSet.has(id)),
    protectedIds,
  };
}

function sameSpecValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameSpecValue(value, right[index]));
  }
  if (
    typeof left === "object" && left !== null &&
    typeof right === "object" && right !== null
  ) {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const keys = Object.keys(leftRecord).sort();
    const rightKeys = Object.keys(rightRecord).sort();
    return keys.length === rightKeys.length && keys.every(
      (key, index) => key === rightKeys[index] && sameSpecValue(leftRecord[key], rightRecord[key]),
    );
  }
  return false;
}

function changedSpecFields(remote: ModelView, current: ModelView): ModelSpecField[] {
  return (remote.specFields ?? []).filter((field) => {
    if (field !== "cost") return !sameSpecValue(remote[field], current[field]);
    const costFields = remote.specCostFields ?? ["input", "output", "cacheRead", "cacheWrite"];
    return costFields.some((costField) =>
      !sameSpecValue(remote.cost?.[costField], current.cost?.[costField]),
    );
  });
}

function combineModelRows(
  remoteModels: readonly ModelView[],
  configuredModels: readonly ModelView[],
): ModelRow[] {
  const rows = new Map<string, ModelRow>();
  for (const model of remoteModels) rows.set(model.id, { ...model, remote: true });
  for (const model of configuredModels) {
    if (!rows.has(model.id)) rows.set(model.id, { ...model, remote: false });
  }
  return [...rows.values()];
}

function formatContext(value: number | undefined, language: InterfaceLanguage): string {
  return value ? value.toLocaleString(language === "en" ? "en-US" : "zh-CN") : "-";
}

function formatAge(value: string | undefined, m: InterfaceMessages): string {
  if (!value) return m.notFetched;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return m.recent;
  const seconds = Math.max(0, Math.floor((Date.now() - milliseconds) / 1_000));
  if (seconds < 60) return m.justNow;
  if (seconds < 3_600) return m.minutesAgo(Math.floor(seconds / 60));
  if (seconds < 86_400) return m.hoursAgo(Math.floor(seconds / 3_600));
  return m.daysAgo(Math.floor(seconds / 86_400));
}

export type ModelFetchSettingsOptions = {
  autoFetch?: boolean;
};

export function mountModelFetchSettings(
  container: HTMLElement,
  context: ControlUiViewContext,
  options: ModelFetchSettingsOptions = {},
) {
  const document = container.ownerDocument;
  const language = interfaceLanguage(context.host.locale);
  const m = messagesFor(language);
  const feature = createModelFetchFeatureClient(context.host);
  const drafts = new Map<string, DraftState>();
  const remotes = new Map<string, RemoteState>();
  let initialized = false;
  let disposed = false;
  let generation = 0;
  let providers: ProviderSummary[] = [];
  let agents: AgentSummary[] = [];
  let currentId = "";
  let search = "";
  let fetching = false;
  let saving = false;
  let planning = false;
  let applying = false;
  let loading = true;
  let error = "";
  let notice = "";
  const activeToasts = new Set<{ element: HTMLElement; timer: ReturnType<typeof setTimeout> }>();
  const protections = new Map<string, ProtectedModel[]>();

  container.replaceChildren();
  container.innerHTML = PAGE_MARKUP;
  const page = container.querySelector<HTMLElement>(".mf-page");
  if (!page) throw new Error("Model Fetch page failed to mount.");
  const pageElement = page;

  const toastRegion = document.createElement("div");
  toastRegion.className = "mf-toast-region";

  const refs = {
    providerSelect: page.querySelector<HTMLSelectElement>('[data-ref="providerSelect"]')!,
    connection: page.querySelector<HTMLElement>('[data-ref="connection"]')!,
    connectionText: page.querySelector<HTMLElement>('[data-ref="connectionText"]')!,
    configPath: page.querySelector<HTMLElement>('[data-ref="configPath"]')!,
    error: page.querySelector<HTMLElement>('[data-ref="error"]')!,
    errorText: page.querySelector<HTMLElement>('[data-ref="errorText"]')!,
    retry: page.querySelector<HTMLButtonElement>('[data-ref="retry"]')!,
    remoteCount: page.querySelector<HTMLElement>('[data-ref="remoteCount"]')!,
    fetchAge: page.querySelector<HTMLElement>('[data-ref="fetchAge"]')!,
    selectedCount: page.querySelector<HTMLElement>('[data-ref="selectedCount"]')!,
    configuredCount: page.querySelector<HTMLElement>('[data-ref="configuredCount"]')!,
    changeCount: page.querySelector<HTMLElement>('[data-ref="changeCount"]')!,
    addedCount: page.querySelector<HTMLElement>('[data-ref="addedCount"]')!,
    updatedCount: page.querySelector<HTMLElement>('[data-ref="updatedCount"]')!,
    removedCount: page.querySelector<HTMLElement>('[data-ref="removedCount"]')!,
    protectedCount: page.querySelector<HTMLElement>('[data-ref="protectedCount"]')!,
    changeList: page.querySelector<HTMLElement>('[data-ref="changeList"]')!,
    fetchButton: page.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!,
    saveButton: page.querySelector<HTMLButtonElement>('[data-ref="saveButton"]')!,
    includeRegex: page.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!,
    excludeRegex: page.querySelector<HTMLInputElement>('[data-ref="excludeRegex"]')!,
    includeNote: page.querySelector<HTMLElement>('[data-ref="includeNote"]')!,
    excludeNote: page.querySelector<HTMLElement>('[data-ref="excludeNote"]')!,
    whitelistBox: page.querySelector<HTMLElement>('[data-ref="whitelistBox"]')!,
    whitelistCount: page.querySelector<HTMLElement>('[data-ref="whitelistCount"]')!,
    agentTargetCount: page.querySelector<HTMLElement>('[data-ref="agentTargetCount"]')!,
    agentTargets: page.querySelector<HTMLElement>('[data-ref="agentTargets"]')!,
    search: page.querySelector<HTMLInputElement>('[data-ref="search"]')!,
    modelRows: page.querySelector<HTMLTableSectionElement>('[data-ref="modelRows"]')!,
    empty: page.querySelector<HTMLElement>('[data-ref="empty"]')!,
    saveState: page.querySelector<HTMLElement>('[data-ref="saveState"]')!,
    footerSaveButton: page.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!,
    applyButton: page.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!,
  };

  function applyStaticTexts() {
    for (const element of pageElement.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const rawKey = element.getAttribute("data-i18n");
      if (!rawKey) continue;
      const value = m[rawKey as keyof InterfaceMessages];
      if (typeof value === "string") element.textContent = value;
    }
    for (const element of pageElement.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]")) {
      const rawKey = element.getAttribute("data-i18n-placeholder");
      if (!rawKey) continue;
      const value = m[rawKey as keyof InterfaceMessages];
      if (typeof value === "string") element.placeholder = value;
    }
    pageElement.querySelector<HTMLElement>(".mf-summary")?.setAttribute("aria-label", m.summaryLabel);
    refs.providerSelect.setAttribute("aria-label", m.chooseProvider);
    refs.retry.textContent = m.retry;
    refs.fetchButton.textContent = m.fetchModels;
    refs.saveButton.textContent = m.saveStrategy;
    refs.footerSaveButton.textContent = m.saveStrategy;
    refs.applyButton.textContent = m.applyStrategy;
    refs.empty.textContent = m.noMatches;
  }

  applyStaticTexts();
  (document.body || container).append(toastRegion);

  function selectedProvider(): ProviderSummary | undefined {
    return providers.find((provider) => provider.id === currentId);
  }

  function currentDraft(): DraftState | undefined {
    return drafts.get(currentId);
  }

  function setError(next: unknown) {
    error = translateBackendError(next, language);
    notice = "";
    clearToasts();
  }

  function setNotice(next: string) {
    notice = next;
    error = "";
    clearToasts();
  }

  function removeToast(active: { element: HTMLElement; timer: ReturnType<typeof setTimeout> }) {
    if (!activeToasts.delete(active)) return;
    clearTimeout(active.timer);
    active.element.remove();
  }

  function clearToasts() {
    for (const active of [...activeToasts]) {
      removeToast(active);
    }
  }

  function showToast(message: string) {
    if (disposed) return;
    const element = document.createElement("div");
    element.className = "mf-toast";
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    element.setAttribute("aria-atomic", "true");
    element.innerHTML = TOAST_MARKUP;
    element.querySelector<HTMLElement>(".mf-toast-message")!.textContent = message;
    const close = element.querySelector<HTMLButtonElement>(".mf-toast-close")!;
    close.setAttribute("aria-label", m.dismissNotice);
    const active = {
      element,
      timer: setTimeout(() => removeToast(active), TOAST_DURATION_MS),
    };
    close.addEventListener("click", () => removeToast(active));
    activeToasts.add(active);
    toastRegion.append(element);
  }

  function renderConnection() {
    const connected = context.host.connection.connected;
    refs.connection.classList.toggle("is-offline", !connected);
    refs.connectionText.textContent = connected ? m.connected : m.waitingConnection;
    refs.providerSelect.setAttribute("aria-label", m.chooseProvider);
  }

  function renderProviderSelect() {
    refs.providerSelect.replaceChildren();
    for (const provider of providers) {
      const option = document.createElement("option");
      option.value = provider.id;
      option.textContent = provider.label;
      option.selected = provider.id === currentId;
      refs.providerSelect.append(option);
    }
    refs.providerSelect.disabled =
      providers.length === 0 || loading || fetching || saving || planning || applying;
  }

  function updateRegexNotes(analysis: ModelFilterAnalysis) {
    const draft = currentDraft()?.filter;
    const includeRegexAnalysis = analyzeModelFilter([], { includeRegex: draft?.includeRegex, replace: true }, language);
    const excludeRegexAnalysis = analyzeModelFilter([], { excludeRegex: draft?.excludeRegex, replace: true }, language);
    const includeError = Boolean(includeRegexAnalysis.error);
    const excludeError = Boolean(excludeRegexAnalysis.error);
    refs.includeRegex.setAttribute("aria-invalid", String(includeError));
    refs.excludeRegex.setAttribute("aria-invalid", String(excludeError));
    refs.includeRegex.disabled = saving || planning || applying;
    refs.excludeRegex.disabled = saving || planning || applying;
    refs.includeNote.textContent =
      includeError ? includeRegexAnalysis.error : m.includeNote;
    refs.excludeNote.textContent =
      excludeError ? excludeRegexAnalysis.error : m.excludeNote;
    refs.includeNote.classList.toggle("is-error", includeError);
    refs.excludeNote.classList.toggle("is-error", excludeError);
    if (draft) {
      if (document.activeElement !== refs.includeRegex) {
        refs.includeRegex.value = draft.includeRegex ?? "";
      }
      if (document.activeElement !== refs.excludeRegex) {
        refs.excludeRegex.value = draft.excludeRegex ?? "";
      }
    }
  }

  function renderWhitelist(draft: ModelFilterConfig) {
    refs.whitelistBox.replaceChildren();
    const ids = draft.manualIds ?? [];
    refs.whitelistCount.textContent = String(ids.length);
    if (ids.length === 0) {
      const empty = document.createElement("span");
      empty.className = "mf-chip-empty";
      empty.textContent = m.whitelistEmpty;
      refs.whitelistBox.append(empty);
      return;
    }

    for (const id of ids) {
      const chip = document.createElement("span");
      chip.className = "mf-chip";
      const label = document.createElement("span");
      label.textContent = id;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.disabled = saving || planning || applying;
      remove.setAttribute("aria-label", m.removeWhitelist(id));
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        if (saving || planning || applying) return;
        const current = currentDraft();
        if (!current) return;
        current.filter = {
          ...current.filter,
          manualIds: (current.filter.manualIds ?? []).filter((item) => item !== id),
          replace: true,
        };
        current.dirty = true;
        notice = "";
        render();
      });
      chip.append(label, remove);
      refs.whitelistBox.append(chip);
    }
  }

  function renderAgentTargets(draft: DraftState | undefined) {
    refs.agentTargets.replaceChildren();
    const selected = new Set(draft?.targetAgents ?? []);
    refs.agentTargetCount.textContent = String(selected.size);

    if (agents.length === 0) {
      const empty = document.createElement("span");
      empty.className = "mf-chip-empty";
      empty.textContent = m.noAgents;
      refs.agentTargets.append(empty);
      return;
    }

    for (const agent of agents) {
      const label = document.createElement("label");
      label.className = "mf-agent-item";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "mf-model-check";
      checkbox.checked = selected.has(agent.id);
      checkbox.disabled = loading || saving || planning || applying;
      checkbox.setAttribute("aria-label", m.overrideAgent(agent.id));
      checkbox.addEventListener("change", () => {
        if (saving || planning || applying) return;
        const current = currentDraft();
        if (!current) return;
        const next = new Set(current.targetAgents);
        if (checkbox.checked) next.add(agent.id);
        else next.delete(agent.id);
        current.targetAgents = [...next].sort((left, right) => left.localeCompare(right));
        current.dirty = true;
        notice = "";
        render();
      });

      const text = document.createElement("span");
      const suffix = agent.hasModelAllowlist ? "" : m.noAllowlist;
      text.textContent = `${agent.id}${suffix}`;

      label.append(checkbox, text);
      refs.agentTargets.append(label);
    }
  }

  function formatSpecValue(value: unknown): string {
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "object" && value !== null) return JSON.stringify(value);
    return value === undefined ? "-" : String(value);
  }

  function renderChangeList(
    changes: ModelChanges,
    remoteModels: readonly ModelView[],
    configuredModels: readonly ModelView[],
  ) {
    refs.addedCount.textContent = String(changes.addedIds.length);
    refs.updatedCount.textContent = String(changes.updatedIds.length);
    refs.removedCount.textContent = String(changes.removedIds.length);
    refs.protectedCount.textContent = String(changes.protectedIds.length);
    refs.changeCount.textContent = String(
      changes.addedIds.length + changes.updatedIds.length + changes.removedIds.length,
    );
    refs.changeList.replaceChildren();

    const appendItem = (kind: string, id: string, detail = "") => {
      const item = document.createElement("div");
      item.className = "mf-change-item";
      const status = document.createElement("span");
      status.className = "mf-change-kind";
      status.textContent = kind;
      const modelId = document.createElement("code");
      modelId.textContent = id;
      item.append(status, modelId);
      if (detail) {
        const value = document.createElement("span");
        value.className = "mf-change-detail";
        value.textContent = detail;
        item.append(value);
      }
      refs.changeList.append(item);
    };

    for (const id of changes.addedIds) appendItem(m.changeAdded, id);
    for (const id of changes.updatedIds) {
      const remote = remoteModels.find((model) => model.id === id);
      const current = configuredModels.find((model) => model.id === id);
      const fields = remote && current ? changedSpecFields(remote, current) : [];
      const detail = fields.flatMap((field) => {
        if (field !== "cost" || !remote || !current) {
          return [`${m.specFieldLabel(field)}: ${formatSpecValue(remote?.[field])}`];
        }
        const costFields = remote.specCostFields ?? ["input", "output", "cacheRead", "cacheWrite"];
        return costFields
          .filter((costField) => !sameSpecValue(remote.cost?.[costField], current.cost?.[costField]))
          .map((costField: ModelCostField) =>
            `${m.costFieldLabel(costField)}: ${formatSpecValue(remote.cost?.[costField])}`,
          );
      }).join("; ");
      appendItem(m.changeUpdated, id, detail);
    }
    for (const id of changes.removedIds) appendItem(m.changeRemoved, id);
    for (const id of changes.protectedIds) appendItem(m.changeProtected, id);

    if (refs.changeList.childElementCount === 0) {
      const empty = document.createElement("p");
      empty.className = "mf-change-empty";
      empty.textContent = m.changeEmpty;
      refs.changeList.append(empty);
    }
  }

  function renderRows(
    rows: ModelRow[],
    configuredIds: Set<string>,
    selected: Set<string>,
    addedIds: string[],
    updatedIds: string[],
    removedIds: string[],
    protectedIds: string[],
    regexError: string,
    manualSet: Set<string>,
    protectedRefs: Map<string, string[]>,
  ) {
    refs.modelRows.replaceChildren();
    const normalizedSearch = search.trim().toLowerCase();
    const visible = rows.filter((model) => {
      if (!normalizedSearch) return true;
      return `${model.id} ${model.name}`.toLowerCase().includes(normalizedSearch);
    });
    refs.empty.hidden = visible.length !== 0;
    const removed = new Set(removedIds);
    const protectedSet = new Set(protectedIds);
    const added = new Set(addedIds);
    const updated = new Set(updatedIds);
    const remote = remotes.get(currentId);

    for (const model of visible) {
      const row = document.createElement("tr");

      const checkCell = document.createElement("td");
      checkCell.className = "mf-check-cell";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "mf-model-check";
      checkbox.checked = manualSet.has(model.id);
      checkbox.disabled = !remote || fetching || loading || saving || planning || applying;
      checkbox.setAttribute("aria-label", m.addToWhitelist(model.id));
      checkbox.addEventListener("change", () => {
        if (saving || planning || applying) return;
        const current = currentDraft();
        if (!current) return;
        const nextIds = new Set(current.filter.manualIds ?? []);
        if (checkbox.checked) nextIds.add(model.id);
        else nextIds.delete(model.id);
        current.filter = {
          ...current.filter,
          manualIds: [...nextIds],
          replace: true,
        };
        current.dirty = true;
        notice = "";
        render();
      });
      checkCell.append(checkbox);

      const idCell = document.createElement("td");
      idCell.className = "mf-model-id";
      idCell.textContent = model.id;

      const nameCell = document.createElement("td");
      nameCell.className = "mf-model-name";
      nameCell.textContent = model.remote ? model.name : m.configuredOnly(model.name);

      const contextCell = document.createElement("td");
      contextCell.className = "mf-model-context";
      contextCell.textContent = formatContext(model.contextWindow, language);

      const resultCell = document.createElement("td");
      const statusList = document.createElement("div");
      statusList.className = "mf-status-list";
      const strategyBadge = document.createElement("span");
      strategyBadge.className = "mf-badge";
      if (regexError && model.remote) {
        strategyBadge.classList.add("is-status-invalid");
        strategyBadge.textContent = m.waitForRegex;
      } else if (manualSet.has(model.id)) {
        strategyBadge.classList.add("is-manual");
        strategyBadge.textContent = m.whitelistBadge;
      } else if (selected.has(model.id)) {
        strategyBadge.classList.add("is-selected");
        strategyBadge.textContent = m.selectedBadge;
      } else {
        strategyBadge.classList.add("is-muted");
        strategyBadge.textContent = m.unselected;
      }

      const configBadge = document.createElement("span");
      configBadge.className = "mf-badge";
      if (protectedSet.has(model.id)) {
        configBadge.classList.add("is-protected");
        configBadge.textContent = m.referenceProtected;
        configBadge.title = m.referenceProtectedTitle(protectedRefs.get(model.id) ?? []);
      } else if (removed.has(model.id)) {
        configBadge.classList.add("is-removed");
        configBadge.textContent = m.willDelete;
      } else if (added.has(model.id)) {
        configBadge.classList.add("is-added");
        configBadge.textContent = m.pendingAdd;
      } else if (updated.has(model.id)) {
        configBadge.classList.add("is-updated");
        configBadge.textContent = m.pendingSpecUpdate;
      } else {
        configBadge.classList.add("is-muted");
        configBadge.textContent = configuredIds.has(model.id) ? m.configuredBadge : m.notConfigured;
      }
      statusList.append(strategyBadge, configBadge);
      resultCell.append(statusList);

      row.append(checkCell, idCell, nameCell, contextCell, resultCell);
      refs.modelRows.append(row);
    }
  }

  function updateButtons(draft: DraftState | undefined, regexError: string) {
    const connected = context.host.connection.connected;
    const hasProvider = Boolean(selectedProvider());
    refs.fetchButton.disabled =
      !connected || !hasProvider || loading || fetching || saving || planning || applying;
    refs.fetchButton.textContent = fetching ? m.fetchingModels : m.fetchModels;
    const saveDisabled =
      !connected ||
      !hasProvider ||
      !draft?.dirty ||
      Boolean(regexError) ||
      saving ||
      planning ||
      applying;
    refs.saveButton.disabled = saveDisabled;
    refs.footerSaveButton.disabled = saveDisabled;
    refs.applyButton.disabled =
      !connected ||
      !hasProvider ||
      loading ||
      !draft ||
      draft.dirty ||
      Boolean(regexError) ||
      fetching ||
      saving ||
      planning ||
      applying;
    refs.applyButton.textContent = applying
      ? m.applyingModels
      : planning
        ? m.planningModels
        : m.applyStrategy;
  }

  function render() {
    const provider = selectedProvider();
    const draft = currentDraft();
    const remote = remotes.get(currentId);
    const filter = draft?.filter ?? provider?.filter ?? { replace: true };
    const remoteModels = remote?.models ?? [];
    const configuredModels = provider?.configuredModels ?? [];
    const analysis = analyzeModelFilter(remoteModels, filter, language);
    const changes = remote
      ? computeModelChanges(
          remoteModels,
          configuredModels,
          filter,
          language,
          (protections.get(currentId) ?? provider?.protectedModels ?? [])
            .map((entry) => entry.modelId),
        )
      : {
          selected: new Set<string>(),
          addedIds: [],
          updatedIds: [],
          removedIds: [],
          protectedIds: (protections.get(currentId) ?? provider?.protectedModels ?? [])
            .map((entry) => entry.modelId),
        };
    const rows = combineModelRows(
      remoteModels.length > 0 ? remoteModels : configuredModels,
      configuredModels,
    );

    renderConnection();
    renderProviderSelect();
    refs.configPath.textContent = provider?.configPath ?? "models.providers.<providerId>.models";
    refs.remoteCount.textContent = String(remoteModels.length);
    refs.fetchAge.textContent = formatAge(remote?.fetchedAt, m);
    refs.selectedCount.textContent = String(changes.selected.size);
    refs.configuredCount.textContent = String(configuredModels.length);
    renderChangeList(changes, remoteModels, configuredModels);
    updateRegexNotes(analysis);
    renderWhitelist(filter);
    renderAgentTargets(draft);
    const protectedRefs = new Map<string, string[]>();
    for (const entry of protections.get(currentId) ?? []) {
      protectedRefs.set(entry.modelId, entry.references);
    }
    renderRows(
      rows,
      new Set(configuredModels.map((model) => model.id)),
      changes.selected,
      changes.addedIds,
      changes.updatedIds,
      changes.removedIds,
      changes.protectedIds,
      analysis.error,
      manualIds(filter),
      protectedRefs,
    );

    refs.error.hidden = !error;
    refs.errorText.textContent = error;
    refs.retry.hidden = !error;
    refs.saveState.classList.toggle("is-dirty", Boolean(draft?.dirty));
    if (!providers.length && !loading) {
      refs.saveState.textContent = m.noProviders;
    } else if (loading) {
      refs.saveState.textContent = m.readingProvider;
    } else if (analysis.error) {
      refs.saveState.textContent = m.fixRegex;
    } else if (draft?.dirty) {
      refs.saveState.textContent = m.unsavedStrategy;
    } else if (notice) {
      refs.saveState.textContent = notice;
    } else {
      refs.saveState.textContent = m.savedStrategy;
    }
    updateButtons(draft, analysis.error);
  }

  async function refreshProviders(initializeDrafts: boolean) {
    const output = await feature.invoke("providers.list", {});
    if (context.signal.aborted || disposed) return;
    providers = output.providers;
    agents = output.agents;
    for (const provider of providers) {
      protections.set(provider.id, provider.protectedModels ?? []);
      if (initializeDrafts || !drafts.has(provider.id)) {
        drafts.set(provider.id, {
          filter: cloneFilter(provider.filter),
          targetAgents: normalizeTargetAgentIds(provider.targetAgents),
          dirty: false,
        });
      }
    }
    if (!providers.some((provider) => provider.id === currentId)) {
      currentId = providers[0]?.id ?? "";
    }
  }

  async function fetchRemote() {
    const provider = selectedProvider();
    if (!provider || fetching || !context.host.connection.connected) return;
    const providerId = provider.id;
    const requestGeneration = ++generation;
    fetching = true;
    error = "";
    notice = "";
    render();
    try {
      let snapshotId: string | undefined;
      let offset = 0;
      let fetchedAt = "";
      const models: ModelView[] = [];
      while (true) {
        const output: FetchModelsOutput = await feature.invoke("models.fetch", {
          provider: providerId,
          ...(snapshotId ? { snapshotId, offset } : {}),
        });
        if (disposed || context.signal.aborted || requestGeneration !== generation) return;
        snapshotId = output.snapshotId;
        fetchedAt = output.fetchedAt;
        models.push(...output.models);
        if (output.nextOffset === undefined) break;
        if (output.nextOffset <= offset) {
          throw new Error("The remote model list returned an invalid page cursor.");
        }
        offset = output.nextOffset;
      }
      remotes.set(providerId, {
        models,
        fetchedAt,
      });
    } catch (cause) {
      if (requestGeneration === generation) setError(cause);
    } finally {
      if (requestGeneration === generation) {
        fetching = false;
        loading = false;
        render();
      }
    }
  }

  async function initialize() {
    loading = true;
    error = "";
    render();
    try {
      await refreshProviders(true);
      loading = false;
      initialized = true;
      render();
      if (options.autoFetch !== false && currentId) await fetchRemote();
    } catch (cause) {
      loading = false;
      setError(cause);
      render();
    }
  }

  async function switchProvider(providerId: string) {
    if (providerId === currentId) {
      render();
      return;
    }
    currentId = providerId;
    search = "";
    refs.search.value = "";
    error = "";
    notice = "";
    render();
    if (options.autoFetch !== false && !remotes.has(providerId)) await fetchRemote();
  }

  async function save() {
    const provider = selectedProvider();
    const draft = currentDraft();
    if (!provider || !draft || saving) return;
    if (analyzeModelFilter([], draft.filter, language).error) return;
    saving = true;
    error = "";
    notice = "";
    render();
    try {
      const output = await feature.invoke("strategy.save", {
        provider: provider.id,
        filter: { ...draft.filter, replace: true },
        targetAgents: draft.targetAgents,
      });
      if (disposed || context.signal.aborted) return;
      provider.filter = cloneFilter(output.filter);
      provider.targetAgents = normalizeTargetAgentIds(output.targetAgents);
      drafts.set(provider.id, {
        filter: cloneFilter(output.filter),
        targetAgents: normalizeTargetAgentIds(output.targetAgents),
        dirty: false,
      });
      showToast(m.savedNotice(provider.label));
    } catch (cause) {
      setError(cause);
    } finally {
      saving = false;
      render();
    }
  }

  async function applyPlan(
    provider: ProviderSummary,
    plan: Pick<ApplyPlan, "fingerprint" | "removedIds">,
    targetAgents: string[],
  ) {
    if (applying) return;
    applying = true;
    let reloadAfterApply = false;
    error = "";
    render();
    try {
      const output: ApplyStrategyOutput = await feature.invoke(
        "strategy.apply",
        {
          provider: provider.id,
          fingerprint: plan.fingerprint,
          expectedRemovals: plan.removedIds,
          targetAgents,
        },
        {
          sessionKey: context.host.sessions.selectedKey || undefined,
        });
      if (disposed || context.signal.aborted) return;
      await refreshProviders(false);
      const syncedSuffix =
        output.syncedAgents.length > 0
          ? m.syncedAgents(output.syncedAgents)
          : output.targetAgents.length > 0
            ? m.targetAgentsNotUpdated
            : "";
      const protectedSuffix =
        output.protectedCount > 0 ? m.protectedCount(output.protectedCount) : "";
      const resetCount = output.sessionSelectionResets;
      const sessionSuffix = resetCount > 0 ? m.resetSessions(resetCount) : "";
      setNotice(
        m.applyNotice(
          output.selectedCount,
          provider.label,
          output.added,
          output.updated,
          output.removed,
          `${syncedSuffix}${protectedSuffix}${sessionSuffix}`,
        ),
      );
      reloadAfterApply = output.persisted;
    } catch (cause) {
      setError(cause);
    } finally {
      applying = false;
      render();
      if (reloadAfterApply && !disposed && !context.signal.aborted) {
        document.defaultView?.location?.reload();
      }
    }
  }

  async function applyLatestChanges() {
    const provider = selectedProvider();
    const draft = currentDraft();
    if (!provider || !draft || draft.dirty || planning || applying) return;
    if (analyzeModelFilter([], draft.filter, language).error) return;
    planning = true;
    error = "";
    notice = "";
    render();
    try {
      const output: PreviewApplyOutput = await feature.invoke("strategy.preview", {
        provider: provider.id,
      });
      if (disposed || context.signal.aborted) return;
      render();
      await applyPlan(provider, output.plan, [...draft.targetAgents]);
    } catch (cause) {
      setError(cause);
    } finally {
      planning = false;
      render();
    }
  }

  function commitRegex(input: HTMLInputElement, key: "includeRegex" | "excludeRegex") {
    if (saving || planning || applying) return;
    const current = currentDraft();
    if (!current || current.filter[key] === input.value) return;
    current.filter = {
      ...current.filter,
      [key]: input.value,
      replace: true,
    };
    current.dirty = true;
    notice = "";
    render();
  }

  function handleRegexKeydown(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    (event.currentTarget as HTMLInputElement).blur();
  }

  /**
   * Commit on every keystroke instead of waiting for `blur`.
   *
   * The save button stays disabled until the draft is dirty, and a disabled
   * button never takes focus away from the regex field, so a blur-only commit
   * deadlocks the save action. `commitRegex` is idempotent, so the blur
   * listener below stays as a fallback for value changes that never fire an
   * `input` event.
   */
  function handleRegexInput(
    event: Event,
    input: HTMLInputElement,
    key: "includeRegex" | "excludeRegex",
  ) {
    if ((event as InputEvent).isComposing) return;
    commitRegex(input, key);
  }

  refs.includeRegex.addEventListener("blur", () =>
    commitRegex(refs.includeRegex, "includeRegex"),
  );
  refs.excludeRegex.addEventListener("blur", () =>
    commitRegex(refs.excludeRegex, "excludeRegex"),
  );
  refs.includeRegex.addEventListener("input", (event) =>
    handleRegexInput(event, refs.includeRegex, "includeRegex"),
  );
  refs.excludeRegex.addEventListener("input", (event) =>
    handleRegexInput(event, refs.excludeRegex, "excludeRegex"),
  );
  refs.includeRegex.addEventListener("compositionend", () =>
    commitRegex(refs.includeRegex, "includeRegex"),
  );
  refs.excludeRegex.addEventListener("compositionend", () =>
    commitRegex(refs.excludeRegex, "excludeRegex"),
  );
  refs.includeRegex.addEventListener("keydown", handleRegexKeydown);
  refs.excludeRegex.addEventListener("keydown", handleRegexKeydown);
  refs.search.addEventListener("input", () => {
    search = refs.search.value;
    render();
  });
  refs.providerSelect.addEventListener("change", () => {
    void switchProvider(refs.providerSelect.value);
  });
  refs.fetchButton.addEventListener("click", () => {
    void fetchRemote();
  });
  for (const button of [refs.saveButton, refs.footerSaveButton]) {
    button.addEventListener("click", () => {
      void save();
    });
  }
  refs.applyButton.addEventListener("click", () => {
    void applyLatestChanges();
  });
  refs.retry.addEventListener("click", () => {
    if (!initialized) void initialize();
    else void fetchRemote();
  });
  const unsubscribe = context.host.subscribe(render);
  const abort = () => {
    if (disposed) return;
    disposed = true;
    generation += 1;
    clearToasts();
    toastRegion.remove();
    unsubscribe();
  };
  context.signal.addEventListener("abort", abort, { once: true });
  if (context.signal.aborted) abort();
  else void initialize();

  return {
    update: render,
    focus: () => refs.providerSelect.focus(),
    dispose: abort,
  };
}

export const modelFetchSettingsView: ControlUiView = (container, context) =>
  mountModelFetchSettings(container, context);
