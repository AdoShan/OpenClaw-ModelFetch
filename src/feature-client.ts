import {
  createFeatureClient,
  type FeatureTransport,
} from "openclaw/plugin-sdk/feature-contract";
import type { ControlUiHost } from "openclaw/plugin-sdk/control-ui";
import { ModelFetchOperationError } from "./operation-errors.js";
import { modelFetchContract } from "./contract.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createModelFetchFeatureClient(host: ControlUiHost) {
  const transport: FeatureTransport = {
    pluginId: host.pluginId,
    signal: host.signal,
    connection: host.connection,
    request: async <T>(method: string, params?: Record<string, unknown>) => {
      const result = await host.request<T>(method, params);
      if (
        method === "plugins.sessionAction" &&
        params?.pluginId === modelFetchContract.pluginId &&
        isRecord(result) &&
        result.ok === false &&
        typeof result.error === "string" &&
        typeof result.code === "string"
      ) {
        throw new ModelFetchOperationError(result.code, result.error);
      }
      return result;
    },
    onEvent: (event, listener) => host.onEvent(event, listener),
    subscribe: (listener) => host.subscribe(listener),
  };

  return createFeatureClient(modelFetchContract, transport);
}
