import { describe, expect, it } from "vitest";
import {
  interfaceLanguage,
  messagesFor,
  translateBackendError,
} from "./ui-messages.js";

describe("settings UI messages", () => {
  it("provides the same message keys in both supported languages", () => {
    expect(Object.keys(messagesFor("en")).sort()).toEqual(
      Object.keys(messagesFor("zh")).sort(),
    );
  });

  it.each([
    [
      "模型列表或筛选策略已变化，请重新预览后再确认应用。",
      "The model list or filter strategy changed. Preview again before applying.",
    ],
    [
      "待删除模型与确认列表不一致，已取消写入。请重新预览。",
      "The deletion list no longer matches the confirmed list; the write was canceled. Preview again.",
    ],
    [
      "Provider 配置在确认后发生变化，已取消写入。请重新预览。",
      "Provider configuration changed after confirmation; the write was canceled. Preview again.",
    ],
    [
      "Provider 筛选策略在确认后发生变化，已取消写入。请重新预览。",
      "Provider filter strategy changed after confirmation; the write was canceled. Preview again.",
    ],
    [
      "模型引用在确认后发生变化，已取消写入。请重新预览。",
      "Model references changed after confirmation; the write was canceled. Preview again.",
    ],
  ])("translates the exact backend message", (source, translated) => {
    expect(translateBackendError(source, "zh")).toBe(source);
    expect(translateBackendError(source, "en")).toBe(translated);
  });

  it("preserves unknown errors rather than guessing from partial text", () => {
    const message = "Provider configuration changed after confirmation";
    expect(translateBackendError(message, "en")).toBe(message);
  });

  it("selects Chinese only for Chinese locales", () => {
    expect(interfaceLanguage("zh-CN")).toBe("zh");
    expect(interfaceLanguage("ZH-Hant")).toBe("zh");
    expect(interfaceLanguage("en-US")).toBe("en");
    expect(interfaceLanguage(undefined)).toBe("en");
  });
});
