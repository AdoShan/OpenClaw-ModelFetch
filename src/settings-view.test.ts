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
  AffectedSession,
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
    unchanged: 1,
    removed: 1,
    selectedIds: openRouterModels.map((model) => model.id),
    protectedModels: [],
    rewrittenReferences: [],
    targetAgents: ["main"],
    syncedAgents: ["main"],
    sessionSelectionResets: 0,
    resetSessionKeys: [],
    models: openRouterModels,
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
      plan: applyPlan(),
      models: openRouterModels,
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
  return [...harness.container.querySelectorAll<HTMLTableRowElement>(".mf-table tbody tr")].find(
    (row) => row.querySelector(".mf-model-id")?.textContent === modelId,
  )?.querySelector<HTMLElement>(".mf-badge");
}

afterEach(() => {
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

  it("lists the exact deletion set before applying replacement", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(
        harness.requests.some((request) => request.actionId === "strategy.preview"),
      ).toBe(true);
    });
    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    expect(
      [...harness.container.querySelectorAll("#mf-delete-title, [data-ref=deleteTitle]")].length,
    ).toBeGreaterThan(0);
    expect(
      harness.container.querySelector('[data-ref="deleteTitle"]')?.textContent,
    ).toBe("确认删除 1 个模型");
    expect(
      [...harness.container.querySelectorAll("[data-ref=deleteList] code")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["stale/model"]);
    expect(
      harness.requests.some((request) => request.actionId === "strategy.apply"),
    ).toBe(false);

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      const apply = harness.requests.find(
        (request) => request.actionId === "strategy.apply",
      );
      expect(apply?.payload).toMatchObject({
        provider: "openrouter",
        fingerprint: "a".repeat(64),
        expectedRemovals: ["stale/model"],
        targetAgents: ["main"],
      });
      expect(apply?.sessionKey).toBe("agent:main:browser");
    });
  });

  it("keeps a confirmation bound to its preview Provider", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const providerSelect = harness.container.querySelector<HTMLSelectElement>(
      '[data-ref="providerSelect"]',
    )!;
    expect(providerSelect.disabled).toBe(true);
    expect(harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')?.disabled)
      .toBe(true);
    const agentTargets = harness.container.querySelectorAll<HTMLInputElement>(
      '[data-ref="agentTargets"] input[type="checkbox"]',
    );
    expect([...agentTargets].every((checkbox) => checkbox.disabled)).toBe(true);
    const includeRegex = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    includeRegex.value = "changed-after-preview";
    includeRegex.dispatchEvent(new harness.window.Event("input", { bubbles: true }));
    const workerTarget = [...agentTargets].find((checkbox) =>
      checkbox.getAttribute("aria-label")?.includes("worker"),
    )!;
    workerTarget.checked = true;
    workerTarget.dispatchEvent(new harness.window.Event("change", { bubbles: true }));
    chooseProvider(harness, "ollama");
    expect(selectedProviderId(harness)).toBe("openrouter");

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() => {
      const apply = harness.requests.find((request) => request.actionId === "strategy.apply");
      expect(apply?.payload).toMatchObject({
        provider: "openrouter",
        targetAgents: ["main"],
      });
    });
  });

  it("releases the Provider selection lock when a confirmation is canceled", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    expect(harness.container.querySelector<HTMLSelectElement>('[data-ref="providerSelect"]')?.disabled)
      .toBe(true);

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="cancelDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    expect(harness.container.querySelector<HTMLSelectElement>('[data-ref="providerSelect"]')?.disabled)
      .toBe(false);
    chooseProvider(harness, "ollama");
    expect(selectedProviderId(harness)).toBe("ollama");
  });

  it("applies a confirmed deletion on the first click and refreshes the page", async () => {
    const harness = createHarness();
    const reload = vi.fn();
    Object.defineProperty(harness.window, "location", {
      configurable: true,
      value: { reload },
    });
    await mountReady(harness);
    const applyButton = harness.container.querySelector<HTMLButtonElement>(
      '[data-ref="applyButton"]',
    )!;
    applyButton.dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(
        harness.requests.filter((request) => request.actionId === "strategy.apply"),
      ).toHaveLength(1);
      expect(dialog.hasAttribute("open")).toBe(false);
      expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent).toBe(
        "已将 3 个模型写入 OpenRouter，新增 1，删除 1；同步 Agent：main",
      );
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });

  it("does not refresh the page when applying fails", async () => {
    const harness = createHarness();
    const reload = vi.fn();
    Object.defineProperty(harness.window, "location", {
      configurable: true,
      value: { reload },
    });
    harness.handlers.set("strategy.apply", async () => {
      throw new Error("apply failed");
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="error"]')?.hasAttribute("hidden")).toBe(
        false,
      );
      expect(reload).not.toHaveBeenCalled();
    });
  });

  it("localizes an apply conflict from its stable code rather than backend copy", async () => {
    const harness = createHarness("en-US");
    await mountReady(harness);
    harness.handlers.set("strategy.apply", async () => {
      throw Object.assign(new Error("服务端文案已变更"), {
        code: MODEL_FETCH_ERROR_CODES.referencesChanged,
      });
    });
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="errorText"]')?.textContent)
        .toBe("Model references changed after confirmation; the write was canceled. Preview again.");
    });
  });

  it("keeps other Provider drafts after applying the active Provider", async () => {
    const harness = createHarness();
    await mountReady(harness);

    chooseProvider(harness, "ollama");
    await vi.waitFor(() => expect(selectedProviderId(harness)).toBe("ollama"));
    const include = harness.container.querySelector<HTMLInputElement>(
      '[data-ref="includeRegex"]',
    )!;
    include.value = "^qwen";
    include.dispatchEvent(new harness.window.Event("blur", { bubbles: false }));

    chooseProvider(harness, "openrouter");
    await vi.waitFor(() => expect(selectedProviderId(harness)).toBe("openrouter"));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() =>
      expect(
        harness.container
          .querySelector<HTMLDialogElement>('[data-ref="deleteDialog"]')
          ?.hasAttribute("open"),
      ).toBe(true),
    );
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    await vi.waitFor(() =>
      expect(
        harness.requests.some((request) => request.actionId === "strategy.apply"),
      ).toBe(true),
    );
    await vi.waitFor(() =>
      expect(harness.container.querySelector('[data-ref="deleteDialog"]')?.hasAttribute("open"))
        .toBe(false),
    );

    chooseProvider(harness, "ollama");
    await vi.waitFor(() => expect(selectedProviderId(harness)).toBe("ollama"));
    expect(harness.container.querySelector<HTMLInputElement>('[data-ref="includeRegex"]')?.value).toBe(
      "^qwen",
    );
  });

  it("shows which references keep a model alive in the delete confirmation", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: [],
          protectedModels: [
            {
              modelId: "stale/model",
              ref: "openrouter/stale/model",
              references: ["agents.defaults.utilityModel", "hooks.gmail.model"],
            },
          ],
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const referenceNote = harness.container.querySelector<HTMLElement>(
      '[data-ref="deleteRefs"]',
    )!;
    expect(referenceNote.hasAttribute("hidden")).toBe(false);
    expect(referenceNote.textContent).toContain("openrouter/stale/model");
    expect(referenceNote.textContent).toContain("agents.defaults.utilityModel");
    expect(referenceNote.textContent).toContain("hooks.gmail.model");
    expect(modelBadge(harness, "stale/model")?.textContent).toBe("引用保护");
    expect(modelBadge(harness, "stale/model")?.title).toContain("hooks.gmail.model");
  });

  it("offers a rewrite dropdown for each protected model, defaulting to the default model", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: [],
          protectedModels: [
            {
              modelId: "stale/model",
              ref: "openrouter/stale/model",
              references: ["agents.defaults.utilityModel"],
            },
          ],
          defaultModelRef: "openrouter/openai/gpt-4o",
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const select = harness.container.querySelector<HTMLSelectElement>(
      ".mf-reference-select",
    )!;
    expect(select).not.toBeNull();
    const options = [...select.options].map((option) => ({
      value: option.value,
      text: option.textContent,
      selected: option.selected,
    }));
    expect(options.map((option) => option.text)).toEqual([
      "默认模型",
      "openai/gpt-4o",
      "anthropic/claude",
      "openai/text-embedding",
      "保留该模型",
    ]);
    expect(options.find((option) => option.text === "默认模型")?.selected).toBe(true);
    expect(options.find((option) => option.text === "保留该模型")?.selected).toBe(false);
  });

  it.each([undefined, "other/default", "openrouter/unselected/model"])(
    "keeps a protected model when default target %s is not a surviving candidate",
    async (defaultModelRef) => {
      const harness = createHarness();
      harness.handlers.set("strategy.preview", async (): Promise<PreviewApplyOutput> => ({
        provider: "openrouter",
        plan: applyPlan({
          removedIds: [],
          protectedModels: [{
            modelId: "stale/model",
            ref: "openrouter/stale/model",
            references: ["agents.defaults.utilityModel"],
          }],
          defaultModelRef,
        }),
        models: openRouterModels,
      }));
      await mountReady(harness);
      harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
        .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
      const dialog = harness.container.querySelector<HTMLDialogElement>('[data-ref="deleteDialog"]')!;
      await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
      const select = harness.container.querySelector<HTMLSelectElement>(".mf-reference-select")!;
      expect([...select.options].find((option) => option.textContent === "默认模型")?.disabled)
        .toBe(true);
      expect([...select.options].find((option) => option.selected)?.textContent).toBe("保留该模型");
      harness.container.querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
        .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
      await vi.waitFor(() => {
        const apply = harness.requests.find((request) => request.actionId === "strategy.apply");
        expect(apply).toBeDefined();
        expect((apply!.payload as { referenceRewrites: unknown }).referenceRewrites).toEqual([]);
      });
    },
  );

  it("offers only unique surviving preview models as rewrite targets", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async (): Promise<PreviewApplyOutput> => ({
      provider: "openrouter",
      plan: applyPlan({
        removedIds: ["stale/model"],
        selectedIds: ["new/model"],
        protectedModels: [{
          modelId: "protected/model",
          ref: "openrouter/protected/model",
          references: ["hooks.gmail.model"],
        }],
      }),
      models: [
        { id: "stale/model", name: "Removed" },
        { id: "unselected/model", name: "Unselected" },
        { id: "new/model", name: "New" },
        { id: "protected/model", name: "Protected" },
        { id: "new/model", name: "Duplicate" },
      ],
    }));
    await mountReady(harness);
    harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    const dialog = harness.container.querySelector<HTMLDialogElement>('[data-ref="deleteDialog"]')!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    const select = harness.container.querySelector<HTMLSelectElement>(".mf-reference-select")!;
    expect([...select.options].map((option) => option.textContent)).toEqual([
      "默认模型", "new/model", "protected/model", "保留该模型",
    ]);
  });

  it("defaults a protected model to its surviving case variant and submits it", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: ["stale/model"],
          protectedModels: [
            {
              modelId: "MiniMax-M3",
              ref: "openrouter/MiniMax-M3",
              references: ["agents.defaults.utilityModel"],
            },
          ],
          selectedIds: ["openai/gpt-4o", "anthropic/claude", "minimax-m3"],
          defaultModelRef: "openrouter/openai/gpt-4o",
        }),
        models: [
          ...openRouterModels,
          { id: "MiniMax-M3", name: "MiniMax M3" },
          { id: "minimax-m3", name: "MiniMax M3" },
        ],
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const select = harness.container.querySelector<HTMLSelectElement>(
      ".mf-reference-select",
    )!;
    expect([...select.options].find((option) => option.selected)?.textContent).toBe(
      "minimax-m3",
    );

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() =>
      expect(
        harness.requests.some((request) => request.actionId === "strategy.apply"),
      ).toBe(true),
    );
    const apply = harness.requests.find(
      (request) => request.actionId === "strategy.apply",
    )!;
    expect((apply.payload as { referenceRewrites?: unknown }).referenceRewrites).toEqual([
      {
        protectedModelId: "MiniMax-M3",
        targetRef: "openrouter/minimax-m3",
        useDefaultModel: false,
      },
    ]);
  });

  it("sends the chosen rewrite target with the apply call", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: [],
          protectedModels: [
            {
              modelId: "stale/model",
              ref: "openrouter/stale/model",
              references: ["agents.defaults.utilityModel"],
            },
          ],
          defaultModelRef: "openrouter/openai/gpt-4o",
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const select = harness.container.querySelector<HTMLSelectElement>(
      ".mf-reference-select",
    )!;
    const anthropic = [...select.options].find(
      (option) => option.textContent === "anthropic/claude",
    )!;
    anthropic.selected = true;
    Object.defineProperty(select, "value", {
      configurable: true,
      value: "openrouter/anthropic/claude",
    });
    select.dispatchEvent(new harness.window.Event("change", { bubbles: true }));

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() =>
      expect(
        harness.requests.some((request) => request.actionId === "strategy.apply"),
      ).toBe(true),
    );
    const apply = harness.requests.find(
      (request) => request.actionId === "strategy.apply",
    )!;
    expect((apply.payload as { referenceRewrites?: unknown }).referenceRewrites).toEqual([
      {
        protectedModelId: "stale/model",
        targetRef: "openrouter/anthropic/claude",
        useDefaultModel: false,
      },
    ]);
  });

  it("keeps a protected model when the user explicitly chooses that option", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: [],
          protectedModels: [
            {
              modelId: "stale/model",
              ref: "openrouter/stale/model",
              references: ["agents.defaults.utilityModel"],
            },
          ],
          defaultModelRef: "openrouter/openai/gpt-4o",
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const select = harness.container.querySelector<HTMLSelectElement>(
      ".mf-reference-select",
    )!;
    const keep = [...select.options].find(
      (option) => option.textContent === "保留该模型",
    )!;
    Object.defineProperty(select, "value", {
      configurable: true,
      value: keep.value,
    });
    select.dispatchEvent(new harness.window.Event("change", { bubbles: true }));

    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() =>
      expect(
        harness.requests.some((request) => request.actionId === "strategy.apply"),
      ).toBe(true),
    );
    const apply = harness.requests.find(
      (request) => request.actionId === "strategy.apply",
    )!;
    expect((apply.payload as { referenceRewrites?: unknown }).referenceRewrites).toEqual([]);
  });

  it("explains a removal that only differs from a surviving model by letter case", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          removedIds: ["stale/model"],
          caseVariants: [
            { removedId: "stale/model", survivingModelId: "Stale/Model" },
          ],
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const note = harness.container.querySelector<HTMLElement>(
      ".mf-delete-item__note",
    )!;
    expect(note.textContent).toBe("与 Stale/Model 是同一个模型，仅大小写不同。");
  });

  it("lists the affected sessions in the delete confirmation", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.preview", async () => {
      const preview: PreviewApplyOutput = {
        provider: "openrouter",
        plan: applyPlan({
          affectedSessions: [
            {
              sessionKey: "agent:main:browser",
              agentId: "main",
              label: "浏览器主会话",
            },
            {
              sessionKey: "agent:worker:cli",
              agentId: "worker",
              label: "Worker CLI",
            },
          ],
        }),
        models: openRouterModels,
      };
      return preview;
    });
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const impact = harness.container.querySelector<HTMLElement>(
      '[data-ref="sessionImpact"]',
    )!;
    expect(impact.hasAttribute("hidden")).toBe(false);
    expect(impact.textContent).toContain("受影响会话");
    expect(impact.textContent).toContain("浏览器主会话");
    expect(impact.textContent).toContain("Worker CLI");
    expect(
      [...impact.querySelectorAll("code")].map((node) => node.textContent),
    ).toEqual(["agent:main:browser", "agent:worker:cli"]);
  });

  it("hides the affected sessions block when no session is affected", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));

    const impact = harness.container.querySelector<HTMLElement>(
      '[data-ref="sessionImpact"]',
    )!;
    expect(impact.hasAttribute("hidden")).toBe(true);
    expect(impact.textContent?.trim()).toBe("");
    expect(impact.querySelectorAll("code")).toHaveLength(0);
  });

  it("reports how many sessions fell back to the default model", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.apply", async () => applyOutput({
      sessionSelectionResets: 1,
      resetSessionKeys: ["agent:main:browser"],
    }));
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent).toContain(
        "已回落 1 个会话到默认模型",
      );
    });
    expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent).not.toContain(
      "当前会话已回落到默认模型",
    );
  });

  it("omits the session fallback notice when no session was reset", async () => {
    const harness = createHarness();
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(
        harness.requests.some((request) => request.actionId === "strategy.apply"),
      ).toBe(true);
    });
    await vi.waitFor(() => {
      const state = harness.container.querySelector('[data-ref="saveState"]')?.textContent ?? "";
      expect(state).toContain("已将");
      expect(state).not.toContain("已回落");
    });
  });

  it("reports the session fallback count for multiple sessions", async () => {
    const harness = createHarness();
    harness.handlers.set("strategy.apply", async () => applyOutput({
      sessionSelectionResets: 3,
      resetSessionKeys: [
        "agent:main:browser",
        "agent:main:cli",
        "agent:worker:cli",
      ],
    }));
    await mountReady(harness);
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="applyButton"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));
    const dialog = harness.container.querySelector<HTMLDialogElement>(
      '[data-ref="deleteDialog"]',
    )!;
    await vi.waitFor(() => expect(dialog.hasAttribute("open")).toBe(true));
    harness.container
      .querySelector<HTMLButtonElement>('[data-ref="confirmDelete"]')!
      .dispatchEvent(new harness.window.Event("click", { bubbles: true }));

    await vi.waitFor(() => {
      expect(harness.container.querySelector('[data-ref="saveState"]')?.textContent).toContain(
        "已回落 3 个会话到默认模型",
      );
    });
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
      harness.container.querySelector<HTMLButtonElement>('[data-ref="applyButton"]')?.disabled,
    ).toBe(true);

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
