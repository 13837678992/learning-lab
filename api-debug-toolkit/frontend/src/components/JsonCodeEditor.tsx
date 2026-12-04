import { useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { closeBrackets } from "@codemirror/autocomplete";
import { json } from "@codemirror/lang-json";
import { EditorView } from "@codemirror/view";
import { Button, Space, Typography } from "antd";
import { ClearOutlined, FormatPainterOutlined } from "@ant-design/icons";

import { MONO } from "@/theme";

interface JsonCodeEditorProps {
  value?: string;
  onChange?: (value: string) => void;
  height?: number | string;
  minHeight?: number | string;
  title?: string;
  placeholder?: string;
}

export type JsonParseResult =
  | { status: "empty"; value: undefined; error: "" }
  | { status: "valid"; value: unknown; error: "" }
  | { status: "invalid"; value: undefined; error: string };

export default function JsonCodeEditor({
  value = "",
  onChange,
  height = 430,
  minHeight = height,
  title = "JSON 编辑器",
  placeholder = '{"name":"foo"}',
}: JsonCodeEditorProps) {
  const parsed = useMemo(() => parseJson(value), [value]);
  const editorHeight = cssSize(height);
  const editorMinHeight = cssSize(minHeight);
  const extensions = useMemo(() => makeJsonEditorExtensions(editorMinHeight), [editorMinHeight]);

  function setValue(next: string) {
    onChange?.(next);
  }

  function formatJson() {
    if (parsed.status === "empty") {
      setValue("{}");
      return;
    }
    if (parsed.status === "valid") {
      setValue(JSON.stringify(parsed.value, null, 2));
    }
  }

  return (
    <div className="param-edit-json-panel">
      <div className="param-edit-json-head">
        <Typography.Text className="param-edit-subtitle">{title}</Typography.Text>
        <Space size={6}>
          <Button size="small" icon={<FormatPainterOutlined />} onClick={formatJson}>
            格式化
          </Button>
          <Button size="small" icon={<ClearOutlined />} onClick={() => setValue("")}>
            清空
          </Button>
        </Space>
      </div>
      <CodeMirror
        value={value}
        height={editorHeight}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          dropCursor: true,
          allowMultipleSelections: true,
          indentOnInput: true,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: true,
          highlightSelectionMatches: true,
          searchKeymap: true,
          foldKeymap: true,
          completionKeymap: true,
          lintKeymap: true,
        }}
        extensions={extensions}
        placeholder={placeholder}
        onChange={(next) => setValue(next)}
      />
      {parsed.status === "invalid" && <pre className="param-json-validation">{parsed.error}</pre>}
    </div>
  );
}

export function parseJson(text: string): JsonParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { status: "empty", value: undefined, error: "" };
  try {
    return { status: "valid", value: JSON.parse(trimmed), error: "" };
  } catch (e) {
    return {
      status: "invalid",
      value: undefined,
      error: e instanceof Error ? e.message : "JSON 解析失败",
    };
  }
}

function makeJsonEditorExtensions(minHeight: string) {
  return [
    json(),
    closeBrackets(),
    EditorView.lineWrapping,
    EditorView.theme({
      "&": {
        minHeight,
        borderRadius: "8px",
        border: "1px solid #E2E8F0",
        overflow: "hidden",
        background: "#F8FAFC",
      },
      ".cm-scroller": {
        fontFamily: MONO,
        fontSize: "12.5px",
        lineHeight: "1.6",
      },
      ".cm-content": {
        minHeight,
        padding: "10px 0",
      },
      ".cm-gutters": {
        background: "#F1F5F9",
        color: "#94A3B8",
        borderRight: "1px solid #E2E8F0",
      },
      ".cm-activeLine": {
        backgroundColor: "rgba(8, 145, 178, 0.08)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "rgba(8, 145, 178, 0.10)",
      },
    }),
  ];
}

function cssSize(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}
