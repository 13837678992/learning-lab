import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import CodeBlock from "@/components/CodeBlock";

describe("CodeBlock", () => {
  it("空串渲染为 (空)", () => {
    render(<CodeBlock text="" />);
    expect(screen.getByText("(空)")).toBeInTheDocument();
  });

  it("有效 JSON 走 react18-json-view 路径", () => {
    const { container } = render(<CodeBlock text='{"a":1,"b":"hello"}' />);
    // react18-json-view 在容器里加 .json-view 包装类
    expect(container.querySelector(".json-view")).toBeInTheDocument();
  });

  it("非 JSON 文本回退到 <pre>", () => {
    const { container } = render(<CodeBlock text="this is plain text" />);
    expect(container.querySelector("pre")).toBeInTheDocument();
    expect(screen.getByText("this is plain text")).toBeInTheDocument();
  });

  it("接受 maxHeight prop", () => {
    const { container } = render(<CodeBlock text="plain" maxHeight={120} />);
    const el = container.querySelector(".code-block") as HTMLElement | null;
    expect(el).toBeTruthy();
    expect(el?.style.maxHeight).toBe("120px");
  });
});
