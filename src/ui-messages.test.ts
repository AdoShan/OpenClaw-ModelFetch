import { describe, expect, it } from "vitest";
import {
  interfaceLanguage,
  messagesFor,
  translateBackendError,
} from "./ui-messages.js";
import {
  MODEL_FETCH_ERROR_CODES,
  MODEL_FETCH_OPERATION_ERROR_MESSAGES,
} from "./operation-errors.js";

describe("settings UI messages", () => {
  it("provides the same message keys in both supported languages", () => {
    expect(Object.keys(messagesFor("en")).sort()).toEqual(
      Object.keys(messagesFor("zh")).sort(),
    );
  });

  it("defines one localized presentation for every stable confirmation code", () => {
    const codes = [
      MODEL_FETCH_ERROR_CODES.staleConfirmation,
      MODEL_FETCH_ERROR_CODES.removalsMismatch,
      MODEL_FETCH_ERROR_CODES.providerChanged,
      MODEL_FETCH_ERROR_CODES.strategyChanged,
      MODEL_FETCH_ERROR_CODES.referencesChanged,
    ];
    for (const code of codes) {
      const error = Object.assign(new Error("fallback"), { code });
      expect(translateBackendError(error, "zh"))
        .toBe(MODEL_FETCH_OPERATION_ERROR_MESSAGES[code]);
      expect(translateBackendError(error, "en")).not.toBe("fallback");
    }
  });

  it.each([
    [MODEL_FETCH_ERROR_CODES.staleConfirmation,
      "The model list or filter strategy changed. Preview again before applying."],
    [MODEL_FETCH_ERROR_CODES.removalsMismatch,
      "The deletion list no longer matches the confirmed list; the write was canceled. Preview again."],
    [MODEL_FETCH_ERROR_CODES.providerChanged,
      "Provider configuration changed after confirmation; the write was canceled. Preview again."],
    [MODEL_FETCH_ERROR_CODES.strategyChanged,
      "Provider filter strategy changed after confirmation; the write was canceled. Preview again."],
    [MODEL_FETCH_ERROR_CODES.referencesChanged,
      "Model references changed after confirmation; the write was canceled. Preview again."],
  ])("localizes error code %s independent of the backend message", (code, translated) => {
    const error = Object.assign(new Error("服务端文案可以独立调整"), { code });
    expect(translateBackendError(error, "zh"))
      .toBe(MODEL_FETCH_OPERATION_ERROR_MESSAGES[code as keyof typeof MODEL_FETCH_OPERATION_ERROR_MESSAGES]);
    expect(translateBackendError(error, "en")).toBe(translated);
  });

  it("preserves unknown coded and uncoded errors without guessing from message text", () => {
    const message = "Provider configuration changed after confirmation";
    expect(translateBackendError(message, "en")).toBe(message);
    expect(translateBackendError(Object.assign(new Error(message), { code: "NEW_CODE" }), "en"))
      .toBe(message);
  });

  it("selects Chinese only for Chinese locales", () => {
    expect(interfaceLanguage("zh-CN")).toBe("zh");
    expect(interfaceLanguage("ZH-Hant")).toBe("zh");
    expect(interfaceLanguage("en-US")).toBe("en");
    expect(interfaceLanguage(undefined)).toBe("en");
  });
});
