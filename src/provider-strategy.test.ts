import { describe, expect, it } from "vitest";
import { resolveProviderStrategy } from "./provider-strategy.js";
import type { ModelFetchConfig } from "./schemas.js";

describe("provider strategy source", () => {
  const factoryConfig: ModelFetchConfig = {
    providers: {
      alpha: { filter: { includeRegex: "factory/" }, targetAgents: ["factory"] },
      fallback: { filter: { manualIds: ["factory-model"] }, targetAgents: ["legacy"] },
    },
  };

  it("uses runtime provider strategies when the runtime provider map exists", () => {
    const runtimeConfig = {
      plugins: {
        entries: {
          "model-fetch": {
            config: {
              providers: {
                alpha: { filter: { includeRegex: "runtime/" }, targetAgents: [" main ", "main"] },
              },
            },
          },
        },
      },
    };
    expect(resolveProviderStrategy("alpha", runtimeConfig, factoryConfig)).toEqual({
      filter: {
        includeRegex: "runtime/",
        excludeRegex: undefined,
        manualIds: undefined,
        replace: undefined,
      },
      targetAgents: ["main"],
    });
  });

  it("falls back to factory providers only when runtime providers are absent", () => {
    const runtimeWithoutProvider = {
      plugins: { entries: { "model-fetch": { config: { otherSetting: true } } } },
    };
    expect(resolveProviderStrategy("fallback", runtimeWithoutProvider, factoryConfig)).toEqual({
      filter: { includeRegex: undefined, excludeRegex: undefined, manualIds: ["factory-model"], replace: undefined },
      targetAgents: ["legacy"],
    });
  });

  it("does not mix factory values when a runtime providers map omits the provider", () => {
    const runtimeConfig = {
      plugins: {
        entries: {
          "model-fetch": { config: { providers: { other: {} } } },
        },
      },
    };
    expect(resolveProviderStrategy("fallback", runtimeConfig, factoryConfig)).toEqual({
      filter: {},
      targetAgents: [],
    });
  });
});
