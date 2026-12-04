import JsonView from "react18-json-view";
import "react18-json-view/src/style.css";

import { MONO } from "@/theme";

/**
 * CodeBlock —— JSON / 文本展示组件,统一封装 react18-json-view。
 *
 * - 文本能被 JSON.parse 成功 → 用 JsonView(可折叠,自带复制/着色)
 * - 否则 → <pre> 等宽文本
 * - maxHeight 控制滚动;collapseDepth 控制默认折叠层级
 */
interface CodeBlockProps {
  text: string;
  maxHeight?: number;
  /** 默认折叠到第几层。0 = 不折叠(全展开);undefined = 用 JsonView 默认。 */
  collapseDepth?: number;
  /** 是否用深色主题(给 TestRunResultModal 用) */
  dark?: boolean;
}

export default function CodeBlock({ text, maxHeight = 420, collapseDepth = 1, dark = false }: CodeBlockProps) {
  const parsed = tryParseJson(text);
  const style: React.CSSProperties = {
    maxHeight,
    overflow: "auto",
    borderRadius: 8,
    fontFamily: MONO,
    fontSize: 12.5,
  };
  if (parsed !== undefined) {
    return (
      <div className={dark ? "code-block code-block--dark" : "code-block code-block--light"} style={style}>
        <JsonView
          src={parsed}
          collapsed={collapseDepth}
          enableClipboard
          displayArrayIndex={false}
          theme={dark ? "vscode" : "github"}
          style={{ padding: "10px 12px", background: "transparent" }}
        />
      </div>
    );
  }
  return (
    <pre
      className={dark ? "code-block code-block--dark" : "code-block code-block--light"}
      style={{ ...style, margin: 0, padding: "10px 12px", whiteSpace: "pre-wrap", wordBreak: "break-all" }}
    >
      {text || "(空)"}
    </pre>
  );
}

function tryParseJson(text: string): unknown | undefined {
  if (!text) return undefined;
  const t = text.trim();
  if (!t) return undefined;
  // 只尝试解析明显像 JSON 的内容
  if (!(t.startsWith("{") || t.startsWith("[") || t.startsWith('"') || /^-?\d/.test(t) || t === "true" || t === "false" || t === "null")) {
    return undefined;
  }
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
}
