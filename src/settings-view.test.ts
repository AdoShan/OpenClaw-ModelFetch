import { afterEach, describe, expect, it, vi } from "vitest";
import { parseHTML } from "linkedom";
import type { ControlUiHost, ControlUiViewContext } from "openclaw/plugin-sdk/control-ui";
import {
  analyzeModelFilter as analyzeModelFilterDefault,
  computeModelChanges,
  mountModelFetchSettings,
} from "./settings-view.js";
import { MODEL_FETCH_ERROR_CODES } from "./operation-errors.js";
import type {
  ApplyPlan,
  ApplyStrategyOutput,
  FetchModelsOutput,
  ListProvidersOutput,
  ModelView,
  PreviewApplyOutput,
} from "./schemas.js";

const analyzeModelFilter: typeof analyzeModelFilterDefault = (models, filter) =>
  analyzeModelFilterDefault(models, filter, "zh");

const openRouterModels: ModelView[] = [
  { id: "openai/gpt-4o", name: "GPT-4o", contextWindow: 128_000 },
  { id: "anthropic/claude", name: "Claude", contextWindow: 200_000 },
  { id: "openai/text-embedding", name: "Embedding", contextWindow: 8_191 },
];

function providersOutput(): ListProvidersOutput {
  return {
    providers: [
      {
        id: "openrouter",
        label: "OpenRouter",
        api: "openai-responses",
        baseUrl: "https://openrouter.ai/api/v1",
        configPath: "models.providers.openrouter.models",
        filter: { includeRegex: "", excludeRegex: "", manualIds: [], replace: true },
        targetAgents: ["main"],
        configuredModels: [
          { id: "openai/gpt-4o", name: "GPT-4o", contextWindow: 128_000 },
          { id: "stale/model", name: "Stale model", contextWindow: 32_000 },
        ],
      },
      {
        id: "ollama",
        label: "Ollama",
        api: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        configPath: "models.providers.ollama.models",
        filter: { manualIds: ["qwen3:latest"], replace: true },
        targetAgents: [],
        configuredModels: [
          { id: "qwen3:latest", name: "Qwen 3" },
        ],
      },
    ],
    agents: [
      { id: "main", hasModelAllowlist: true },
      { id: "worker", hasModelAllowlist: false },
    ],
  };
}

function fetchOutput(provider = "openrouter"): FetchModelsOutput {
  return {
    provider,
    fetchedAt: "2026-10-21T06:00:00.000Z",
    snapshotId: "snapshot-1",
    models:
      provider === "openrouter"
        ? openRouterModels
        : [{ id: "qwen3:latest", name: "Qwen 3" }],
  };
}

function applyPlan(overrides: Partial<ApplyPlan> = {}): ApplyPlan {
  return {
    fingerprint: "a".repeat(64),
    fetchedAt: "2026-10-21T06:00:00.000Z",
    fetchedCount: 3,
    addedIds: [],
    removedIds: ["stale/model"],
    protectedModels: [],
    caseVariants: [],
    selectedIds: openRouterModels.map((model) => model.id),
    unchangedCount: 1,
    affectedSessions: [],
    ...overrides,
  };
}

function applyOutput(overrides: Partial<ApplyStrategyOutput> = {}): ApplyStrategyOutput {
  return {
    provider: "openrouter",
    persisted: true,
    configPath: "/tmp/openclaw.json",
    fetchedAt: "2026-10-21T06:00:00.000Z",
    fetchedCount: 3,
    added: 1,
    updated: 0,
    unchanged: 1,
    removed: 1,
    selectedCount: openRouterModels.length,
    protectedCount: 0,
    targetAgents: ["main"],
    syncedAgents: ["main"],
    sessionSelectionResets: 0,
    ...overrides,
  };
}

function createHarness(locale = "zh-CN") {
  const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
  const container = document.createElement("div");
  document.body.append(container);
  const controller = new window.AbortController();
  const requests: { actionId: string; payload: unknown; sessionKey?: string }[] = [];
  const handlers = new Map<string, (payload: unknown) => Promise<unknown>>();
  handlers.set("providers.list", async () => providersOutput());
  handlers.set("models.fetch", async (payload) => {
    const provider = (payload as { provider: string }).provider;
    return fetchOutput(provider);
  });
  handlers.set("strategy.preview", async () => {
    const preview: PreviewApplyOutput = {
      provider: "openrouter",
      plan: {
        fingerprint: applyPlan().fingerprint,
        removedIds: applyPlan().removedIds,
      },
    };
    return preview;
  });
  handlers.set("strategy.apply", async () => applyOutput());

  const host = {
    apiVersion: 1,
    pluginId: "model-fetch",
    signal: controller.signal,
    basePath: "",
    locale,
    redact: (text: string) => text,
    connection: {
      connected: true,
      canRead: true,
      canWrite: true,
      canGrant: false,
      canAdmin: false,
      assistantAgentId: null,
    },
    request: async (method: string, params?: Record<string, unknown>) => {
      expect(method).toBe("plugins.sessionAction");
      const actionId = String(params?.actionId);
      requests.push({
        actionId,
        payload: params?.payload,
        sessionKey:
          typeof params?.sessionKey === "string" ? params.sessionKey : undefined,
      });
      const handler = handlers.get(actionId);
      if (!handler) return { ok: false, error: `missing ${actionId}` };
      try {
        return { ok: true, result: await handler(params?.payload) };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          ...(error && typeof error === "object" && "code" in error &&
            typeof error.code === "string" ? { code: error.code } : {}),
        };
      }
    },
    onEvent: () => () => undefined,
    subscribe: () => () => undefined,
    sessions: { selectedKey: "agent:main:browser" },
    agents: {},
    navigation: {},
    ui: {},
  } as unknown as ControlUiHost;
  const context = {
    host,
    signal: controller.signal,
    props: {},
    presented: true,
    mountDefault: () => () => undefined,
  } as ControlUiViewContext;

  return {
    window,
    document,
    container,
    context,
    controller,
    requests,
    handlers,
  };
}

async function mountReady(harness: ReturnType<typeof createHarness>) {
  const view = mountModelFetchSettings(harness.container, harness.context, {
    autoFetch: false,
  });
  await vi.waitFor(() => {
    expect(harness.container.querySelectorAll('[data-ref="providerSelect"] option')).toHaveLength(2);
  });
  return view;
}

function chooseProvider(
  harness: ReturnType<typeof createHarness>,
  providerId: string,
) {
  const select = harness.container.querySelector<HTMLSelectElement>(
    '[data-ref="providerSelect"]',
  )!;
  for (const option of select.options) {
    option.selected = option.value === providerId;
  }
  Object.defineProperty(select, "value", {
    configurable: true,
    value: providerId,
  });
  select.dispatchEvent(new harness.window.Event("change", { bubbles: true }));
}

function selectedProviderId(harness: ReturnType<typeof createHarness>) {
  return [
    ...harness.container.querySelectorAll<HTMLOptionElement>(
      '[data-ref="providerSelect"] option',
    ),
  ].find((option) => option.selected)?.value;
}

function modelCheckbox(
  harness: ReturnType<typeof createHarness>,
  modelId: string,
) {
  return [...harness.container.querySelectorAll<HTMLTableRowElement>(".mf-table tbody tr")]
    .find(
      (row) =>
        row.querySelector(".mf-model-id")?.textContent === modelId,
    )
    ?.querySelector<HTMLInputElement>(".mf-model-check");
}

function modelBadge(harness: ReturnType<typeof createHarness>, modelId: string) {
  const row = [...harness.container.querySelectorAll<HTMLTableRowElement>(".mf-table tbody tr")].find(
    (row) => row.querySelector(".mf-model-id")?.textContent === modelId,
  );
  const badges = row?.querySelectorAll<HTMLElement>(".mf-badge");
  return badges?.item(badges.length - 1);
}

function modelBadges(harness: ReturnType<typeof createHarness>, modelId: string) {
  const row = [...harness.container.querySelectorAll<HTMLTableRowElement>(".mf-table tbody tr")].find(
    (row) => row.querySelector(".mf-model-id")?.textContent === modelId,
  );
  return [...(row?.querySelectorAll<HTMLElement>(".mf-badge") ?? [])].map((badge) => badge.textContent);
}

async function flushMicrotasks() {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

function saveOutputFor(payload: unknown) {
  const request = payload as { provider: string; filter: unknown; targetAgents?: string[] };
  return {
    provider: request.provider,
    savedAt: "2026-10-21T06:00:00.000Z",
    configPath: "/tmp/openclaw.json",
    filter: request.filter,
    targetAgents: request.targetAgents ?? [],
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("model filter helpers", () => {
  it("applies regex and lets a manual whitelist override exclusions", () => {
    const analysis = analyzeModelFilter(openRouterModels, {
      includeRegex: "^openai/",
      excludeRegex: "embedding",
      manualIds: ["anthropic/claude"],
      replace: true,
    });
    expect([...analysis.selected]).toEqual([
      "openai/gpt-4o",
      "anthropic/claude",
    ]);
    expect(analysis.error).toBe("");
  });

  it("calculates replacement additions and removals per provider", () => {
    const changes = computeModelChanges(
      openRouterModels,
      [
        { id: "openai/gpt-4o", name: "GPT-4o" },
        { id: "stale/model", name: "Stale" },
      ],
      { includeRegex: "^openai/gpt", manualIds: [], replace: true },
    );
    expect(changes.addedIds).toEqual([]);
    expect(changes.removedIds).toEqual(["stale/model"]);
  });
});

describe("Model Fetch settings view", () => {
  it("renders the settings interface in the WebUI language", async () => {
    const harness = createHarness("en-US");
    await mountReady(harness);

    expect(harness.container.querySelector(".mf-eyebrow")?.textContent).toBe(
      "Model discovery and filtering",
    );
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')?.textContent,
    ).toBe("Fetch remote models");
    expect(
      harness.container.querySelector<HTMLInputElement>('[data-ref="search"]')?.placeholder,
    ).toBe("Search model ID or name");
    expect(harness.container.querySelector(".mf-summary")?.getAttribute("aria-label")).toBe(
      "Model summary",
    );
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="saveButton"]')?.textContent,
    ).toBe("Save strategy");
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')?.textContent,
    ).toBe("Save strategy");
  });

  it("localizes dynamic regex errors in the WebUI language", async () => {
    const harness = createHarness("en-US");
    await mountReady(harness);
    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "[";
    include.dispatchEvent(new harness.window.Event("blur", { bubbles: false }));

    expect(
      harness.container.querySelector<HTMLElement>('[data-ref="includeNote"]')?.textContent,
    ).toMatch(/^Invalid include regex: /);
    expect(
      harness.container.querySelector<HTMLElement>('[data-ref="saveState"]')?.textContent,
    ).toBe("Fix the regex before saving or applying");
  });

  it("renders one Provider selector and keeps remote fetch read-only", async () => {
    const harness = createHarness();
    await mountReady(harness);
    const select = harness.container.querySelector<HTMLSelectElement>(
      '[data-ref="providerSelect"]',
    )!;
    expect(select.options).toHaveLength(2);
    expect(select.value).toBe("openrouter");

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent).toBe("3");
    });
    expect(
      harness.requests.filter((request) => request.actionId === "models.fetch"),
    ).toHaveLength(1);
    expect(
      harness.requests.some(
        (request) =>
          request.actionId === "strategy.save" || request.actionId === "strategy.apply",
      ),
    ).toBe(false);
  });

  it("updates regex selection while typing and enables saving without a blur", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="selectedCount"]')?.textContent).toBe("3");
    });

    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(harness.container.querySelector('[data-ref="selectedCount"]')?.textContent).toBe("1");

    // The save button must become usable without a blur, otherwise a
    // disabled button keeps the field focused and the save can never start.
    expect(harness.container.querySelector('[data-ref="saveButton"]')?.hasAttribute("disabled")).toBe(
      false,
    );
    expect(harness.container.querySelector('[data-ref="applyButton"]')?.hasAttribute("disabled")).toBe(
      true,
    );
  });

  it("keeps the save button disabled until the regex actually changes", async () => {
    const harness = createHarness();
    await mountReady(harness);

    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(harness.container.querySelector('[data-ref="saveButton"]')?.hasAttribute("disabled")).toBe(
      true,
    );

    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(harness.container.querySelector('[data-ref="saveButton"]')?.hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("preserves independent unsaved drafts while switching Providers", async () => {
    const harness = createHarness();
    await mountReady(harness);
    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("blur", { bubbles: false }));
    expect(harness.container.querySelector<HTMLElement>('[data-ref="saveState"]')?.textContent).toContain(
      "未保存",
    );

    chooseProvider(harness, "ollama");
    await vi.waitFor(() => {
      expect(selectedProviderId(harness)).toBe("ollama");
    });
    expect(harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')?.value).toBe(
      "",
    );

    chooseProvider(harness, "openrouter");
    await vi.waitFor(() => {
      expect(selectedProviderId(harness)).toBe("openrouter");
    });
    expect(harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')?.value).toBe(
      "^anthropic/",
    );
    expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent).toContain(
      "未保存",
    );
  });

  it("saves manual whitelist entries for the active Provider only", async () => {
    const harness = createHarness();
    let savedPayload: unknown;
    harness.handlers.set("strategy.save", async (payload) => {
      savedPayload = payload;
      return {
        provider: "openrouter",
        savedAt: "2026-10-21T06:00:00.000Z",
        configPath: "/tmp/openclaw.json",
        filter: (payload as { filter: unknown }).filter,
      };
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => expect(modelCheckbox(harness, "anthropic/claude")).toBeTruthy());

    const checkbox = modelCheckbox(harness, "anthropic/claude")!;
    checkbox.checked = true;
    checkbox.dispatchEvent(new harness.window.Event("change", { bubbles: true }));
    expect(harness.container.querySelector('[data-ref="whitelistCount"]')?.textContent).toBe("1");

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="saveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => expect(savedPayload).toBeTruthy());
    expect(savedPayload).toMatchObject({
      provider: "openrouter",
      filter: {
        manualIds: ["anthropic/claude"],
        replace: true,
      },
      targetAgents: ["main"],
    });
  });

  it("mirrors the save strategy button in the footer and reuses its action and disabled state", async () => {
    const harness = createHarness("en-US");
    let savedPayload: unknown;
    let finishSave: (() => void) | undefined;
    harness.handlers.set("strategy.save", async (payload) => {
      savedPayload = payload;
      await new Promise<void>((resolve) => {
        finishSave = resolve;
      });
      return saveOutputFor(payload);
    });
    await mountReady(harness);

    const topSave = harness.container.querySelector<HTMLButtonElement>('[data-ref="saveButton"]')!;
    const footerSave = harness.container.querySelector<HTMLButtonElement>(
      '[data-ref="footerSaveButton"]',
    )!;
    const apply = harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!;
    expect(topSave.textContent).toBe("Save strategy");
    expect(footerSave.textContent).toBe("Save strategy");
    expect(footerSave.nextElementSibling).toBe(apply);
    expect(topSave.disabled).toBe(true);
    expect(footerSave.disabled).toBe(true);

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(topSave.disabled).toBe(false);
    expect(footerSave.disabled).toBe(false);
    expect(apply.disabled).toBe(true);

    footerSave.dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    expect(topSave.disabled).toBe(true);
    expect(footerSave.disabled).toBe(true);
    await vi.waitFor(() => expect(savedPayload).toBeTruthy());
    expect(savedPayload).toMatchObject({
      provider: "openrouter",
      filter: { includeRegex: "^anthropic/", replace: true },
      targetAgents: ["main"],
    });
    expect(harness.requests.filter((request) => request.actionId === "strategy.save"))
      .toHaveLength(1);

    finishSave?.();
    await vi.waitFor(() => {
      expect(harness.document.body.querySelector(".mf-toast-message")?.textContent)
        .toBe("Filter strategy for OpenRouter saved");
    });
    expect(topSave.disabled).toBe(true);
    expect(footerSave.disabled).toBe(true);
    expect(apply.disabled).toBe(false);
  });

  it("shows save success as an accessible toast that auto-dismisses", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.save", async (payload) => saveOutputFor(payload));
    await mountReady(harness);
    vi.useFakeTimers();

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await flushMicrotasks();

    const region = harness.document.body.querySelector<HTMLElement>(".mf-toast-region")!;
    const toast = region.querySelector<HTMLElement>(".mf-toast")!;
    const message = toast.querySelector<HTMLElement>(".mf-toast-message")!;
    const close = toast.querySelector<HTMLButtonElement>(".mf-toast-close")!;
    expect(region.getAttribute("role")).toBeNull();
    expect(region.getAttribute("aria-atomic")).toBeNull();
    expect(toast.getAttribute("role")).toBe("status");
    expect(toast.getAttribute("aria-live")).toBe("polite");
    expect(toast.getAttribute("aria-atomic")).toBe("true");
    expect(message.textContent).toBe("OpenRouter 的筛选策略已保存");
    expect(close.getAttribute("aria-label")).toBe("关闭通知");
    expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent)
      .toBe("策略已保存；应用时会重新获取远端模型并校验删除项");

    vi.advanceTimersByTime(3_999);
    expect(region.querySelectorAll(".mf-toast")).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(region.querySelectorAll(".mf-toast")).toHaveLength(0);
  });

  it("appends consecutive toasts with independent expiry and dismissal", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.save", async (payload) => saveOutputFor(payload));
    await mountReady(harness);
    vi.useFakeTimers();

    const saveFromFooter = async () => {
      harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!
        .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
      await flushMicrotasks();
    };

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    await saveFromFooter();
    const region = harness.document.body.querySelector<HTMLElement>(".mf-toast-region")!;
    const toastMessages = () =>
      [...region.querySelectorAll<HTMLElement>(".mf-toast-message")].map((item) => item.textContent);
    expect(toastMessages()).toEqual(["OpenRouter 的筛选策略已保存"]);

    vi.advanceTimersByTime(3_000);
    chooseProvider(harness, "ollama");
    await flushMicrotasks();
    const ollamaInclude = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    ollamaInclude.value = "qwen";
    ollamaInclude.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    await saveFromFooter();

    expect(harness.document.body.querySelectorAll(".mf-toast-region")).toHaveLength(1);
    expect(toastMessages()).toEqual([
      "OpenRouter 的筛选策略已保存",
      "Ollama 的筛选策略已保存",
    ]);
    expect(vi.getTimerCount()).toBe(2);

    vi.advanceTimersByTime(1_000);
    expect(toastMessages()).toEqual(["Ollama 的筛选策略已保存"]);
    vi.advanceTimersByTime(3_000);
    expect(toastMessages()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    ollamaInclude.value = "qwen3";
    ollamaInclude.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    await saveFromFooter();
    ollamaInclude.value = "qwen3:latest";
    ollamaInclude.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    await saveFromFooter();
    expect(toastMessages()).toEqual([
      "Ollama 的筛选策略已保存",
      "Ollama 的筛选策略已保存",
    ]);
    expect(vi.getTimerCount()).toBe(2);

    region.querySelectorAll<HTMLButtonElement>(".mf-toast-close")[0]
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    expect(toastMessages()).toEqual(["Ollama 的筛选策略已保存"]);
    expect(vi.getTimerCount()).toBe(1);

    region.querySelector<HTMLButtonElement>(".mf-toast-close")!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    expect(toastMessages()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears all toast timers and removes its portal when unmounted", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.save", async (payload) => saveOutputFor(payload));
    const view = await mountReady(harness);
    vi.useFakeTimers();

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await flushMicrotasks();
    include.value = "^anthropic/claude";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await flushMicrotasks();
    expect(harness.document.body.querySelectorAll(".mf-toast")).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(2);

    view.dispose();
    expect(harness.document.body.querySelector(".mf-toast-region")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(4_000);
    expect(harness.document.body.querySelector(".mf-toast-region")).toBeNull();
  });

  it("keeps errors and apply results inline instead of using toasts", async () => {
    const harness = createHarness();
    const reload = vi.fn();
    Object.defineProperty(harness.window, "location", {
      configurable: true,
      value: { reload },
    });
    harness.handlers.set("strategy.save", async (payload) => saveOutputFor(payload));
    await mountReady(harness);

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^anthropic/";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(harness.document.body.querySelectorAll(".mf-toast")).toHaveLength(1);
    });

    const applyButton = harness.container.querySelector<HTMLButtonElement>(
      '[data-ref="applyButton"]',
    )!;
    harness.handlers.set("strategy.apply", async () => {
      throw new Error("apply failed");
    });
    applyButton.dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="errorText"]')?.textContent)
        .toBe("apply failed");
    });
    expect(harness.container.querySelector('[data-ref="error"]')?.getAttribute("role")).toBe("alert");
    expect(harness.document.body.querySelectorAll(".mf-toast")).toHaveLength(0);

    harness.handlers.set("strategy.apply", async () => applyOutput());
    applyButton.dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent)
        .toContain("已将 3 个模型写入 OpenRouter");
    });
    expect(harness.document.body.querySelectorAll(".mf-toast")).toHaveLength(0);
  });

  it("updates the change panel as the filter changes", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent)
      .toBe("3"));
    expect(harness.container.querySelector('[data-ref="addedCount"]')?.textContent).toBe("2");
    expect(harness.container.querySelector('[data-ref="removedCount"]')?.textContent).toBe("1");
    expect(harness.container.querySelector('[data-ref="changeList"]')?.textContent)
      .toContain("stale/model");

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^openai/gpt-4o$";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(harness.container.querySelector('[data-ref="addedCount"]')?.textContent).toBe("0");
    expect(harness.container.querySelector('[data-ref="removedCount"]')?.textContent).toBe("1");
    expect(harness.container.querySelector('[data-ref="changeCount"]')?.textContent).toBe("1");
  });

  it("shows strategy and config status as separate model tags", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent)
      .toBe("3"));
    expect(harness.container.querySelector(".mf-table thead")?.textContent)
      .toContain("策略 / 配置状态");
    expect(modelBadges(harness, "openai/gpt-4o")).toEqual(["策略选中", "已配置"]);
    expect(modelBadges(harness, "anthropic/claude")).toEqual(["策略选中", "待添加"]);
    expect(modelBadges(harness, "stale/model")).toEqual(["未选中", "将移除"]);

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "^openai/gpt-4o$";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(modelBadges(harness, "anthropic/claude")).toEqual(["未选中", "未配置"]);

    const whitelist = modelCheckbox(harness, "anthropic/claude")!;
    whitelist.checked = true;
    whitelist.dispatchEvent(new harness.window.Event("change", { bubbles: true }));
    expect(modelBadges(harness, "anthropic/claude")).toEqual(["白名单", "待添加"]);
  });

  it("does not show a destructive config result while the regex is invalid", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent)
      .toBe("3"));

    const include = harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')!;
    include.value = "(";
    include.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    expect(modelBadges(harness, "openai/gpt-4o")).toEqual(["等待修正正则", "已配置"]);
    expect(harness.container.querySelector('[data-ref="removedCount"]')?.textContent).toBe("0");
  });

  it("marks only removal candidates as retained by reference", async () => {
    const harness = createHarness();
    const output = providersOutput();
    output.providers[0].protectedModels = [
      { modelId: "openai/gpt-4o", ref: "openrouter/openai/gpt-4o", references: ["agents.defaults.model"] },
      { modelId: "stale/model", ref: "openrouter/stale/model", references: ["hooks.gmail.model"] },
    ];
    harness.handlers.set("providers.list", async () => output);
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent)
      .toBe("3"));
    expect(modelBadges(harness, "openai/gpt-4o")).toEqual(["策略选中", "已配置"]);
    expect(modelBadges(harness, "stale/model")).toEqual(["未选中", "引用保护"]);
  });

  it("shows remote spec changes in the panel and model row", async () => {
    const harness = createHarness();
    harness.handlers.set("models.fetch", async () => ({
      provider: "openrouter",
      fetchedAt: "2026-10-21T06:00:00.000Z",
      snapshotId: "snapshot-1",
      models: [
        { ...openRouterModels[0], contextWindow: 256_000, maxTokens: 64_000,
          specFields: ["name", "contextWindow", "maxTokens"] },
        ...openRouterModels.slice(1),
      ],
    }));
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="updatedCount"]')?.textContent)
      .toBe("1"));
    const changeText = harness.container.querySelector('[data-ref="changeList"]')?.textContent ?? "";
    expect(changeText).toContain("上下文: 256000");
    expect(changeText).toContain("最大输出: 64000");
    expect(changeText).not.toContain("128000");
    expect(changeText).not.toContain("名称:");
    expect(modelBadges(harness, "openai/gpt-4o")).toEqual(["策略选中", "规格待更新"]);
  });

  it("loads every page of a remote model snapshot", async () => {
    const harness = createHarness();
    const models = Array.from({ length: 3 }, (_, index) => ({
      id: `provider/model-${index}`,
      name: `Model ${index}`,
    }));
    harness.handlers.set("models.fetch", async (payload) => {
      const request = payload as { offset?: number; snapshotId?: string };
      const offset = request.offset ?? 0;
      const end = Math.min(offset + 2, models.length);
      return {
        provider: "openrouter",
        fetchedAt: "2026-10-21T06:00:00.000Z",
        snapshotId: "snapshot-1",
        ...(end < models.length ? { nextOffset: end } : {}),
        models: models.slice(offset, end),
      };
    });
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="fetchButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="remoteCount"]')?.textContent)
      .toBe("3"));
    const pages = harness.requests.filter((request) => request.actionId === "models.fetch");
    expect(pages).toHaveLength(2);
    expect(pages[1].payload).toEqual({ provider: "openrouter", snapshotId: "snapshot-1", offset: 2 });
  });

  it("applies on the first click without a confirmation dialog and refreshes on success", async () => {
    const harness = createHarness();
    const reload = vi.fn();
    Object.defineProperty(harness.window, "location", {
      configurable: true,
      value: { reload },
    });
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(harness.requests.filter((request) => request.actionId === "strategy.preview")).toHaveLength(1);
      expect(harness.requests.filter((request) => request.actionId === "strategy.apply")).toHaveLength(1);
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(harness.container.querySelector('[data-ref="deleteDialog"]')).toBeNull();
    expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent)
      .toBe("已将 3 个模型写入 OpenRouter，新增 1，更新 0，删除 1；同步 Agent：main");
  });

  it("shows reference-protected models and keeps them without asking for rewrites", async () => {
    const harness = createHarness();
    const protectedModel = {
      modelId: "stale/model",
      ref: "openrouter/stale/model",
      references: ["agents.defaults.utilityModel", "hooks.gmail.model"],
    };
    const providers = providersOutput();
    providers.providers[0].protectedModels = [protectedModel];
    harness.handlers.set("providers.list", async () => providers);
    harness.handlers.set("strategy.preview", async (): Promise<PreviewApplyOutput> => ({
      provider: "openrouter",
      plan: { fingerprint: "a".repeat(64), removedIds: [] },
    }));
    let finishApply: (() => void) | undefined;
    harness.handlers.set("strategy.apply", async () => {
      await new Promise<void>((resolve) => { finishApply = resolve; });
      return applyOutput({ protectedCount: 1, removed: 0 });
    });
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="protectedCount"]')?.textContent)
      .toBe("1"));
    expect(modelBadges(harness, "stale/model")).toEqual(["未选中", "引用保护"]);
    expect(modelBadge(harness, "stale/model")?.title).toContain("hooks.gmail.model");
    finishApply?.();
    await vi.waitFor(() => expect(harness.requests.some((request) => request.actionId === "strategy.apply"))
      .toBe(true));
    const applyRequest = harness.requests.find((request) => request.actionId === "strategy.apply")!;
    expect(applyRequest.payload).not.toHaveProperty("referenceRewrites");
  });

  it("does not refresh the page when applying fails", async () => {
    const harness = createHarness();
    const reload = vi.fn();
    Object.defineProperty(harness.window, "location", {
      configurable: true,
      value: { reload },
    });
    harness.handlers.set("strategy.apply", async () => { throw new Error("apply failed"); });
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="errorText"]')?.textContent)
      .toBe("apply failed"));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reports session fallback counts after applying", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.apply", async () => applyOutput({
      sessionSelectionResets: 2,
    }));
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent)
      .toContain("已回落 2 个会话到默认模型"));
  });

  it("blocks saving and applying when either regex is invalid", async () => {
    const harness = createHarness();
    await mountReady(harness);
    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "(";
    include.dispatchEvent(new harness.window.Event("blur", { bubbles: false }));

    expect(harness.container.querySelector('[data-ref="includeNote"]')?.textContent).toContain(
      "包含正则格式错误",
    );
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="saveButton"]')?.disabled,
    ).toBe(true);
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="footerSaveButton"]')?.disabled,
    ).toBe(true);
    expect(
      harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')?.disabled,
    ).toBe(true);
    expect(harness.document.body.querySelectorAll(".mf-toast")).toHaveLength(0);

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="saveButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      harness.requests.some(
        (request) =>
          request.actionId === "strategy.save" ||
          request.actionId === "strategy.apply" ||
          request.actionId === "strategy.preview",
      ),
    ).toBe(false);
  });
});
