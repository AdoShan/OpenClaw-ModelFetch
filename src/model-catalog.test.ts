import { describe, expect, it } from "vitest";
import {
  extractModelCatalogPage,
  mapFetchedRows,
  type ProviderLike,
} from "./model-catalog.js";

describe("model catalog response normalization", () => {
  it("maps provider metadata and converts per-token pricing to OpenClaw units", () => {
    const models = mapFetchedRows(
      "openai",
      { baseUrl: "https://api.example/v1", api: "openai-completions" },
      [{
        id: " model-a ",
        name: "Model A",
        context_length: 200_000,
        top_provider: { max_completion_tokens: 32_000 },
        architecture: { input_modalities: ["text", "image"] },
        supported_parameters: ["reasoning", "tools"],
        pricing: {
          prompt: "0.000001",
          completion: "0.000002",
          input_cache_read: "0.00000025",
          input_cache_write: "0.0000005",
        },
      }],
    );

    expect(models).toEqual([{
      id: "model-a",
      name: "Model A",
      reasoning: true,
      input: ["text", "image"],
      cost: { input: 1, output: 2, cacheRead: 0.25, cacheWrite: 0.5 },
      contextWindow: 200_000,
      maxTokens: 32_000,
      specFields: ["name", "contextWindow", "maxTokens", "reasoning", "input", "cost"],
      specCostFields: ["input", "output", "cacheRead", "cacheWrite"],
    }]);
  });

  it("marks only explicitly reported spec fields for safe refresh", () => {
    const [model] = mapFetchedRows(
      "provider",
      { baseUrl: "https://api.example/v1" },
      [{ id: "model-a", context_length: 64_000 }],
    );
    expect(model.specFields).toEqual(["contextWindow"]);
  });

  it("does not infer input modalities from unrelated capabilities", () => {
    const [model] = mapFetchedRows(
      "provider",
      { baseUrl: "https://api.example/v1" },
      [{ id: "model-a", capabilities: ["reasoning"] }],
    );
    expect(model.specFields).toEqual(["reasoning"]);
  });

  it("tracks only reported cost subfields", () => {
    const [model] = mapFetchedRows(
      "provider",
      { baseUrl: "https://api.example/v1" },
      [{ id: "model-a", pricing: { prompt: "0.01" } }],
    );
    expect(model.specFields).toEqual(["cost"]);
    expect(model.specCostFields).toEqual(["input"]);
    expect(model.cost).toMatchObject({ input: 10_000 });
  });

  it("uses Ollama names as IDs, keeps its display name canonical, and deduplicates rows", () => {
    const models = mapFetchedRows(
      "ollama",
      { baseUrl: "http://localhost:11434", api: "ollama" },
      [
        { name: "llama3:latest", model: "ignored-model", details: { context_length: 8_192 } },
        { name: "llama3:latest", model: "duplicate" },
        { model: "fallback-model", context_size: 16_384 },
        null,
      ],
    );

    expect(models.map(({ id, name, contextWindow }) => ({ id, name, contextWindow }))).toEqual([
      { id: "llama3:latest", name: "llama3:latest", contextWindow: 8_192 },
      { id: "fallback-model", name: "fallback-model", contextWindow: 16_384 },
    ]);
  });

  it("accepts arrays and the supported catalog envelope keys", () => {
    const provider: ProviderLike = { baseUrl: "https://api.example/v1" };
    const rows = [{ id: "one" }];

    expect(extractModelCatalogPage(rows, provider)).toEqual({ rows });
    expect(extractModelCatalogPage({ data: rows }, provider)).toEqual({ rows });
    expect(extractModelCatalogPage({ models: rows }, provider)).toEqual({ rows });
    expect(extractModelCatalogPage({ results: rows }, provider)).toEqual({ rows });
  });

  it.each([
    ["last_id", { last_id: "cursor-a" }],
    ["next_cursor", { next_cursor: "cursor-a" }],
    ["nextCursor", { nextCursor: "cursor-a" }],
    ["last row id", { data: [{ id: "cursor-a" }] }],
    ["last row name", { data: [{ name: "cursor-a" }] }],
    ["last row model", { data: [{ model: "cursor-a" }] }],
  ])("extracts pagination cursors from %s", (_label, cursor) => {
    expect(extractModelCatalogPage(
      { data: [{ id: "model-a" }], has_more: true, ...cursor },
      { baseUrl: "https://api.example/v1", api: "openai-completions" },
    ).nextCursor).toBe("cursor-a");
  });

  it("keeps Ollama responses unpaginated even if they contain has_more", () => {
    expect(extractModelCatalogPage(
      { models: [{ name: "local" }], has_more: true, last_id: "ignored" },
      { baseUrl: "http://localhost:11434", api: "ollama" },
    )).toEqual({ rows: [{ name: "local" }] });
  });

  it("rejects unsupported bodies and paginated responses without a cursor", () => {
    const provider = { baseUrl: "https://api.example/v1", api: "openai-completions" };
    expect(() => extractModelCatalogPage(null, provider)).toThrow(/JSON object or array/);
    expect(() => extractModelCatalogPage({ error: "no models" }, provider)).toThrow(/supported models array/);
    expect(() => extractModelCatalogPage({ data: [], has_more: true }, provider))
      .toThrow(/did not include a cursor/);
  });
});
