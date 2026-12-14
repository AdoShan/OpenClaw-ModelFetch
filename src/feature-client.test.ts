import { describe, expect, it, vi } from "vitest";
import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";
import { createModelFetchFeatureClient } from "./feature-client.js";
import { ModelFetchOperationError } from "./operation-errors.js";

function createHost(result: unknown) {
  return {
    pluginId: "model-fetch",
    signal: new AbortController().signal,
    connection: { connected: true },
    request: vi.fn(async () => result),
    onEvent: vi.fn(() => () => undefined),
    subscribe: vi.fn(() => () => undefined),
  } as unknown as ControlUiHost;
}

describe("Model Fetch feature client", () => {
  it("preserves coded action errors before the SDK client drops their code", async () => {
    const host = createHost({
      ok: false,
      error: "Provider state changed",
      code: "PROVIDER_CONFIG_CHANGED",
    });
    const client = createModelFetchFeatureClient(host);

    await expect(client.invoke("providers.list", {})).rejects.toMatchObject({
      name: "ModelFetchOperationError",
      code: "PROVIDER_CONFIG_CHANGED",
      message: "Provider state changed",
    });
    expect(host.request).toHaveBeenCalledWith("plugins.sessionAction", {
      pluginId: "model-fetch",
      actionId: "providers.list",
      payload: {},
    });
  });

  it("leaves uncoded host transport failures under SDK error handling", async () => {
    const host = createHost({ ok: false, error: "Request denied" });
    const client = createModelFetchFeatureClient(host);

    await expect(client.invoke("providers.list", {})).rejects.toThrow("Request denied");
    await expect(client.invoke("providers.list", {})).rejects.not.toBeInstanceOf(
      ModelFetchOperationError,
    );
  });
});
