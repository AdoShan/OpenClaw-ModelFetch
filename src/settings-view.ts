import type { ControlUiView, ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import { normalizeTargetAgentIds } from "./agent-targets.js";
import { evaluateModelFilter } from "./filter-policy.js";
import { createModelFetchFeatureClient } from "./feature-client.js";
import { interfaceLanguage, messagesFor, translateBackendError } from "./ui-messages.js";
import type { InterfaceLanguage, InterfaceMessages } from "./ui-messages.js";
import {
  buildReferenceRewrites,
  buildRewriteCandidates,
  DEFAULT_MODEL_OPTION,
  defaultRewriteChoice,
  KEEP_MODEL_OPTION,
  type RewriteCandidate,
} from "./reference-review.js";
import type {
  AffectedSession,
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

type PendingReview = {
  provider: ProviderSummary;
  plan: ApplyPlan;
  targetAgents: string[];
  rewriteCandidates: RewriteCandidate[];
  rewriteSelections: Map<string, string>;
  defaultModelRef?: string;
};

export type ModelFilterAnalysis = {
  selected: Set<string>;
  error: string;
};

export type ModelChanges = {
  selected: Set<string>;
  addedIds: string[];
  removedIds: string[];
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
      <div class="mf-stat">
        <span class="mf-stat-label" data-i18n="changes">变更</span>
        <strong class="mf-stat-value" data-ref="changeCount">0</strong>
        <small class="mf-stat-note" data-ref="changeDetail"></small>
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
              <th data-i18n="tableResult">筛选结果</th>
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
        <button class="mf-button is-primary" data-ref="applyButton" type="button" disabled data-i18n="applyStrategy">应用策略到配置</button>
      </div>
    </footer>

    <dialog class="mf-dialog" data-ref="deleteDialog" aria-labelledby="mf-delete-title">
      <div class="mf-dialog-head">
        <h3 id="mf-delete-title" data-ref="deleteTitle">确认删除模型</h3>
        <p data-ref="deleteDescription"></p>
      </div>
      <div class="mf-dialog-body">
        <p data-ref="confirmRemove" data-i18n="confirmRemove">请确认要移除的模型：</p>
        <div class="mf-delete-list" data-ref="deleteList"></div>
        <div class="mf-reference-note" data-ref="deleteRefs" hidden></div>
        <div class="mf-reference-note" data-ref="sessionImpact" hidden>
          <p data-ref="sessionImpactTitle"></p>
          <div data-ref="sessionImpactList"></div>
        </div>
      </div>
      <div class="mf-dialog-actions">
        <button class="mf-button" data-ref="cancelDelete" type="button" data-i18n="cancel">取消</button>
        <button class="mf-button is-danger" data-ref="confirmDelete" type="button" data-i18n="confirmApply">确认应用并删除</button>
      </div>
    </dialog>
  </div>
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
): ModelChanges {
  const analysis = analyzeModelFilter(models, filter, language);
  const configuredIds = configured.map((model) => model.id);
  const configuredSet = new Set(configuredIds);
  const finalSelected = new Set(analysis.selected);
  for (const id of manualIds(filter)) {
    if (configuredSet.has(id)) finalSelected.add(id);
  }

  return {
    selected: finalSelected,
    addedIds: [...analysis.selected].filter((id) => !configuredSet.has(id)),
    removedIds: configuredIds.filter((id) => !finalSelected.has(id)),
  };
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
  let previewing = false;
  let applying = false;
  let loading = true;
  let error = "";
  let notice = "";
  let pendingReview: PendingReview | null = null;
  const protections = new Map<string, ProtectedModel[]>();

  container.replaceChildren();
  container.innerHTML = PAGE_MARKUP;
  const page = container.querySelector<HTMLElement>(".mf-page");
  if (!page) throw new Error("Model Fetch page failed to mount.");
  const pageElement = page;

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
    changeDetail: page.querySelector<HTMLElement>('[data-ref="changeDetail"]')!,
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
    applyButton: page.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!,
    deleteDialog: page.querySelector<HTMLDialogElement>('[data-ref="deleteDialog"]')!,
    deleteTitle: page.querySelector<HTMLElement>('[data-ref="deleteTitle"]')!,
    deleteDescription: page.querySelector<HTMLElement>('[data-ref="deleteDescription"]')!,
    deleteList: page.querySelector<HTMLElement>('[data-ref="deleteList"]')!,
    confirmRemove: page.querySelector<HTMLElement>('[data-ref="confirmRemove"]')!,
    deleteRefs: page.querySelector<HTMLElement>('[data-ref="deleteRefs"]')!,
    sessionImpact: page.querySelector<HTMLElement>('[data-ref="sessionImpact"]')!,
    sessionImpactTitle: page.querySelector<HTMLElement>('[data-ref="sessionImpactTitle"]')!,
    sessionImpactList: page.querySelector<HTMLElement>('[data-ref="sessionImpactList"]')!,
    cancelDelete: page.querySelector<HTMLButtonElement>('[data-ref="cancelDelete"]')!,
    confirmDelete: page.querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!,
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
    refs.applyButton.textContent = m.applyStrategy;
    refs.cancelDelete.textContent = m.cancel;
    refs.confirmDelete.textContent = m.confirmApply;
    refs.deleteDescription.textContent = m.deleteDescriptionBase;
    refs.empty.textContent = m.noMatches;
  }

  applyStaticTexts();

  function selectedProvider(): ProviderSummary | undefined {
    return providers.find((provider) => provider.id === currentId);
  }

  function currentDraft(): DraftState | undefined {
    return drafts.get(currentId);
  }

  function setError(next: unknown) {
    error = translateBackendError(next, language);
    notice = "";
  }

  function setNotice(next: string) {
    notice = next;
    error = "";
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
      providers.length === 0 || loading || fetching || saving || previewing || applying ||
      pendingReview !== null;
  }

  function updateRegexNotes(analysis: ModelFilterAnalysis) {
    const draft = currentDraft()?.filter;
    const includeRegexAnalysis = analyzeModelFilter([], { includeRegex: draft?.includeRegex, replace: true }, language);
    const excludeRegexAnalysis = analyzeModelFilter([], { excludeRegex: draft?.excludeRegex, replace: true }, language);
    const includeError = Boolean(includeRegexAnalysis.error);
    const excludeError = Boolean(excludeRegexAnalysis.error);
    refs.includeRegex.setAttribute("aria-invalid", String(includeError));
    refs.excludeRegex.setAttribute("aria-invalid", String(excludeError));
    refs.includeRegex.disabled = pendingReview !== null;
    refs.excludeRegex.disabled = pendingReview !== null;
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
      remove.disabled = pendingReview !== null;
      remove.setAttribute("aria-label", m.removeWhitelist(id));
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        if (pendingReview) return;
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
      checkbox.disabled = loading || saving || previewing || applying || pendingReview !== null;
      checkbox.setAttribute("aria-label", m.overrideAgent(agent.id));
      checkbox.addEventListener("change", () => {
        if (pendingReview) return;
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

  function renderRows(
    rows: ModelRow[],
    selected: Set<string>,
    removedIds: string[],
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
    const remote = remotes.get(currentId);

    for (const model of visible) {
      const row = document.createElement("tr");

      const checkCell = document.createElement("td");
      checkCell.className = "mf-check-cell";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "mf-model-check";
      checkbox.checked = manualSet.has(model.id);
      checkbox.disabled = !remote || fetching || loading || pendingReview !== null;
      checkbox.setAttribute("aria-label", m.addToWhitelist(model.id));
      checkbox.addEventListener("change", () => {
        if (pendingReview) return;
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
      const badge = document.createElement("span");
      badge.className = "mf-badge";
      if (regexError && model.remote) {
        badge.classList.add("is-removed");
        badge.textContent = m.waitForRegex;
      } else if (protectedRefs.has(model.id)) {
        badge.classList.add("is-protected");
        badge.textContent = m.referenceProtected;
        badge.title = m.referenceProtectedTitle(protectedRefs.get(model.id) ?? []);
      } else if (removed.has(model.id)) {
        badge.classList.add("is-removed");
        badge.textContent = m.willDelete;
      } else if (manualSet.has(model.id)) {
        badge.classList.add("is-manual");
        badge.textContent = m.whitelistBadge;
      } else if (selected.has(model.id)) {
        badge.classList.add("is-selected");
        badge.textContent = m.selectedBadge;
      } else {
        badge.classList.add("is-muted");
        badge.textContent = model.remote ? m.unselected : m.configuredBadge;
      }
      resultCell.append(badge);

      row.append(checkCell, idCell, nameCell, contextCell, resultCell);
      refs.modelRows.append(row);
    }
  }

  function updateButtons(draft: DraftState | undefined, regexError: string) {
    const connected = context.host.connection.connected;
    const hasProvider = Boolean(selectedProvider());
    refs.fetchButton.disabled =
      !connected || !hasProvider || loading || fetching || saving || previewing || applying ||
      pendingReview !== null;
    refs.fetchButton.textContent = fetching ? m.fetchingModels : m.fetchModels;
    refs.saveButton.disabled =
      !connected ||
      !hasProvider ||
      !draft?.dirty ||
      Boolean(regexError) ||
      saving ||
      previewing ||
      applying ||
      pendingReview !== null;
    refs.applyButton.disabled =
      !connected ||
      !hasProvider ||
      loading ||
      !draft ||
      draft.dirty ||
      Boolean(regexError) ||
      fetching ||
      saving ||
      previewing ||
      applying ||
      pendingReview !== null;
    refs.applyButton.textContent = applying
      ? m.applyingModels
      : previewing
        ? m.previewingModels
        : m.applyStrategy;
    refs.confirmDelete.disabled = applying;
    refs.cancelDelete.disabled = applying;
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
      ? computeModelChanges(remoteModels, configuredModels, filter, language)
      : {
          selected: new Set<string>(),
          addedIds: [],
          removedIds: [],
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
    refs.changeCount.textContent = String(changes.addedIds.length + changes.removedIds.length);
    refs.changeDetail.textContent =
      `${m.addedShort} ${changes.addedIds.length} · ${m.removedShort} ${changes.removedIds.length}`;
    updateRegexNotes(analysis);
    renderWhitelist(filter);
    renderAgentTargets(draft);
    const protectedRefs = new Map<string, string[]>();
    for (const entry of protections.get(currentId) ?? []) {
      protectedRefs.set(entry.modelId, entry.references);
    }
    renderRows(
      rows,
      changes.selected,
      changes.removedIds,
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
    if (pendingReview || !provider || fetching || !context.host.connection.connected) return;
    const providerId = provider.id;
    const requestGeneration = ++generation;
    fetching = true;
    error = "";
    notice = "";
    render();
    try {
      const output: FetchModelsOutput = await feature.invoke("models.fetch", {
        provider: providerId,
      });
      if (disposed || context.signal.aborted || requestGeneration !== generation) return;
      remotes.set(providerId, {
        models: output.models,
        fetchedAt: output.fetchedAt,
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
    if (pendingReview || providerId === currentId) {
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
    if (pendingReview || !provider || !draft || saving) return;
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
      setNotice(m.savedNotice(provider.label));
    } catch (cause) {
      setError(cause);
    } finally {
      saving = false;
      render();
    }
  }

  function openDeleteDialog() {
    if (typeof refs.deleteDialog.showModal === "function") {
      if (!refs.deleteDialog.open) refs.deleteDialog.showModal();
    } else {
      refs.deleteDialog.setAttribute("open", "");
    }
  }

  function closeDeleteDialog() {
    if (applying) return;
    pendingReview = null;
    render();
    if (typeof refs.deleteDialog.close === "function" && refs.deleteDialog.open) {
      refs.deleteDialog.close();
    } else {
      refs.deleteDialog.removeAttribute("open");
    }
  }

  function renderDeleteReferences(entries: ProtectedModel[], review: PendingReview) {
    refs.deleteRefs.replaceChildren();
    refs.deleteRefs.hidden = entries.length === 0;
    if (entries.length === 0) return;

    const heading = document.createElement("p");
    heading.textContent = m.referenceNote(entries.length);
    refs.deleteRefs.append(heading);

    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "mf-reference-item";
      const ref = document.createElement("code");
      ref.textContent = entry.ref;
      const paths = document.createElement("span");
      paths.textContent =
        language === "en" ? entry.references.join(", ") : entry.references.join("、");
      const details = document.createElement("div");
      details.className = "mf-reference-details";
      details.append(ref, paths);
      row.append(details);

      const select = document.createElement("select");
      select.className = "mf-select mf-reference-select";
      select.setAttribute("aria-label", m.referenceRewriteLabel);
      select.setAttribute("data-model-id", entry.modelId);

      const defaultOption = document.createElement("option");
      defaultOption.value = DEFAULT_MODEL_OPTION;
      defaultOption.textContent = m.referenceRewriteDefault;
      defaultOption.disabled =
        !review.defaultModelRef ||
        !review.rewriteCandidates.some(
          (candidate) => candidate.ref === review.defaultModelRef,
        );
      select.append(defaultOption);

      for (const candidate of review.rewriteCandidates) {
        const option = document.createElement("option");
        option.value = candidate.ref;
        option.textContent = candidate.label;
        select.append(option);
      }

      const keepOption = document.createElement("option");
      keepOption.value = KEEP_MODEL_OPTION;
      keepOption.textContent = m.referenceRewriteKeep;
      select.append(keepOption);

      // Prefer a safe case-variant or default-model rewrite, otherwise keep
      // the protected model selected so applying cannot create a dangling
      // reference by accident.
      const chosen = review.rewriteSelections.get(entry.modelId);
      const selectedValue = chosen ?? defaultRewriteChoice(
        entry,
        review.rewriteCandidates,
        review.defaultModelRef,
      );
      for (const option of select.options) {
        if (option.value === selectedValue) option.selected = true;
      }
      select.addEventListener("change", () => {
        review.rewriteSelections.set(entry.modelId, select.value);
      });

      row.append(select);
      refs.deleteRefs.append(row);
    }
  }

  function renderAffectedSessions(entries: AffectedSession[]) {
    refs.sessionImpactList.replaceChildren();
    refs.sessionImpact.hidden = entries.length === 0;
    refs.sessionImpactTitle.textContent = "";
    if (entries.length === 0) return;

    refs.sessionImpactTitle.textContent = m.sessionNote(entries.length);
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "mf-reference-item";
      const label = document.createElement("span");
      const readable = entry.label.trim();
      label.textContent =
        readable.length > 0 ? readable : entry.agentId.trim() || entry.sessionKey;
      const key = document.createElement("code");
      key.textContent = entry.sessionKey;
      row.append(label, key);
      refs.sessionImpactList.append(row);
    }
  }

  async function applyPlan(review: PendingReview) {
    if (applying) return;
    const { provider, plan } = review;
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
          referenceRewrites: buildReferenceRewrites(
            plan.protectedModels,
            review.rewriteSelections,
            review.rewriteCandidates,
            review.defaultModelRef,
          ),
          targetAgents: review.targetAgents,
        },
        {
          sessionKey: context.host.sessions.selectedKey || undefined,
        });
      if (disposed || context.signal.aborted) return;
      remotes.set(provider.id, {
        models: output.models,
        fetchedAt: output.fetchedAt,
      });
      const protectedModels = output.protectedModels;
      protections.set(provider.id, protectedModels);
      await refreshProviders(false);
      const syncedSuffix =
        output.syncedAgents.length > 0
          ? m.syncedAgents(output.syncedAgents)
          : output.targetAgents.length > 0
            ? m.targetAgentsNotUpdated
            : "";
      const protectedSuffix =
        protectedModels.length > 0 ? m.protectedCount(protectedModels.length) : "";
      const resetCount = output.sessionSelectionResets;
      const sessionSuffix = resetCount > 0 ? m.resetSessions(resetCount) : "";
      setNotice(
        m.applyNotice(
          output.selectedIds.length,
          provider.label,
          output.added,
          output.removed,
          `${syncedSuffix}${protectedSuffix}${sessionSuffix}`,
        ),
      );
      pendingReview = null;
      if (typeof refs.deleteDialog.close === "function" && refs.deleteDialog.open) {
        refs.deleteDialog.close();
      } else {
        refs.deleteDialog.removeAttribute("open");
      }
      reloadAfterApply = output.persisted;
    } catch (cause) {
      setError(cause);
      pendingReview = null;
      if (typeof refs.deleteDialog.close === "function" && refs.deleteDialog.open) {
        refs.deleteDialog.close();
      } else {
        refs.deleteDialog.removeAttribute("open");
      }
    } finally {
      applying = false;
      render();
      if (reloadAfterApply && !disposed && !context.signal.aborted) {
        document.defaultView?.location?.reload();
      }
    }
  }

  async function previewAndApply() {
    const provider = selectedProvider();
    const draft = currentDraft();
    if (pendingReview || !provider || !draft || draft.dirty || previewing || applying) return;
    if (analyzeModelFilter([], draft.filter, language).error) return;
    previewing = true;
    error = "";
    notice = "";
    render();
    try {
      const output: PreviewApplyOutput = await feature.invoke("strategy.preview", {
        provider: provider.id,
      });
      if (disposed || context.signal.aborted) return;
      const hasDirectRemovals = output.plan.removedIds.length > 0;
      const protectedModels = output.plan.protectedModels;
      remotes.set(provider.id, {
        models: output.models,
        fetchedAt: output.plan.fetchedAt,
      });
      if (!hasDirectRemovals && protectedModels.length === 0) {
        await applyPlan({
          provider,
          plan: output.plan,
          targetAgents: [...draft.targetAgents],
          rewriteCandidates: [],
          rewriteSelections: new Map(),
          defaultModelRef: output.plan.defaultModelRef,
        });
        return;
      }

      const rewriteCandidates = buildRewriteCandidates(
        provider.id,
        output.plan,
        output.models,
      );
      const review: PendingReview = {
        provider,
        plan: output.plan,
        targetAgents: [...draft.targetAgents],
        rewriteCandidates,
        rewriteSelections: new Map(),
        defaultModelRef: output.plan.defaultModelRef,
      };
      pendingReview = review;
      const caseVariants = output.plan.caseVariants;
      const affectedSessions = output.plan.affectedSessions;
      protections.set(provider.id, protectedModels);
      renderAffectedSessions(affectedSessions);
      previewing = false;
      render();

      refs.deleteTitle.textContent = hasDirectRemovals
        ? m.deleteTitle(output.plan.removedIds.length)
        : m.protectedReviewTitle(protectedModels.length);
      refs.deleteDescription.textContent = hasDirectRemovals
        ? m.deleteDescriptionProvider(provider.label)
        : m.protectedReviewDescription(provider.label);
      refs.confirmRemove.textContent = hasDirectRemovals
        ? m.confirmRemove
        : m.protectedReviewPrompt;
      refs.confirmDelete.textContent = hasDirectRemovals
        ? m.confirmApply
        : m.confirmReview;
      refs.deleteList.replaceChildren();
      refs.deleteList.hidden = !hasDirectRemovals;
      for (const id of output.plan.removedIds) {
        const row = document.createElement("div");
        row.className = "mf-delete-item";
        const code = document.createElement("code");
        code.textContent = id;
        row.append(code);

        const variant = caseVariants.find((entry) => entry.removedId === id);
        if (variant) {
          const note = document.createElement("span");
          note.className = "mf-delete-item__note";
          note.textContent = m.caseVariantNote(variant.survivingModelId);
          row.append(note);
        }
        refs.deleteList.append(row);
      }
      renderDeleteReferences(protectedModels, review);
      openDeleteDialog();
    } catch (cause) {
      pendingReview = null;
      setError(cause);
    } finally {
      previewing = false;
      render();
    }
  }

  function commitRegex(input: HTMLInputElement, key: "includeRegex" | "excludeRegex") {
    if (pendingReview) return;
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
  refs.saveButton.addEventListener("click", () => {
    void save();
  });
  refs.applyButton.addEventListener("click", () => {
    void previewAndApply();
  });
  refs.cancelDelete.addEventListener("click", closeDeleteDialog);
  refs.deleteDialog.addEventListener("cancel", (event) => {
    if (applying) {
      event.preventDefault();
      return;
    }
    pendingReview = null;
    render();
  });
  refs.deleteDialog.addEventListener("close", () => {
    if (applying || !pendingReview) return;
    pendingReview = null;
    render();
  });
  refs.confirmDelete.addEventListener("click", () => {
    if (pendingReview) void applyPlan(pendingReview);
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
    pendingReview = null;
    unsubscribe();
    if (typeof refs.deleteDialog.close === "function" && refs.deleteDialog.open) {
      refs.deleteDialog.close();
    }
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
