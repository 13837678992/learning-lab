import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";

import { useClipboardSniffer, looksLikeApiSnippet } from "@/hooks/useClipboardSniffer";

describe("looksLikeApiSnippet", () => {
  it("识别 fetch(…) 开头", () => {
    expect(looksLikeApiSnippet('fetch("https://x")')).toBe(true);
    expect(looksLikeApiSnippet("fetch('/x')")).toBe(true);
  });
  it("识别 curl 开头", () => {
    expect(looksLikeApiSnippet("curl https://x")).toBe(true);
  });
  it("识别裸 URL", () => {
    expect(looksLikeApiSnippet("https://api.example.com/x")).toBe(true);
  });
  it("忽略无关文本", () => {
    expect(looksLikeApiSnippet("hello world")).toBe(false);
    expect(looksLikeApiSnippet("")).toBe(false);
  });
});

describe("useClipboardSniffer", () => {
  let readText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    readText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { readText },
    });
    // 默认 visible
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function Probe({ onApi }: { onApi: (t: string) => void }) {
    useClipboardSniffer(onApi);
    return null;
  }

  it("focus 事件 + 可见 + 匹配文本 → 触发 onApi", async () => {
    readText.mockResolvedValue('fetch("https://x")');
    const onApi = vi.fn();
    render(<Probe onApi={onApi} />);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onApi).toHaveBeenCalledWith('fetch("https://x")');
  });

  it("focus 事件 + 不可见 → 不读剪贴板", async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    readText.mockResolvedValue('fetch("https://x")');
    const onApi = vi.fn();
    render(<Probe onApi={onApi} />);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(readText).not.toHaveBeenCalled();
    expect(onApi).not.toHaveBeenCalled();
  });

  it("相同文本不会重复触发", async () => {
    readText.mockResolvedValue('fetch("https://x")');
    const onApi = vi.fn();
    render(<Probe onApi={onApi} />);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onApi).toHaveBeenCalledTimes(1);
  });

  it("非匹配文本 → 不触发 onApi", async () => {
    readText.mockResolvedValue("hello world");
    const onApi = vi.fn();
    render(<Probe onApi={onApi} />);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onApi).not.toHaveBeenCalled();
  });

  it("没有 clipboard API 时不抛错", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    const onApi = vi.fn();
    render(<Probe onApi={onApi} />);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(onApi).not.toHaveBeenCalled();
  });
});
