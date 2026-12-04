import {
  Alert,
  Badge,
  Button,
  ConfigProvider,
  Descriptions,
  Modal,
  Spin,
  Tabs,
  Tag,
  theme as antdTheme,
} from "antd";
import { ReloadOutlined, ThunderboltOutlined } from "@ant-design/icons";

import CodeBlock from "@/components/CodeBlock";
import MethodPill from "@/components/MethodPill";
import type { KV, RunResult } from "@/types";
import { MONITOR_BG, MONO } from "@/theme";

/**
 * TestRunResultModal —— 「测试运行」结果展示弹窗,模拟一个深色「显示器」。
 * 顶部 sticky 头:运行状态 + 方法 + URL + 状态码 + 耗时;支持重跑。
 * 三个 Tab:Body(默认)/ Headers / Request。
 * 主体使用 react18-json-view(经 CodeBlock 封装),自动折叠顶层数组/对象。
 */
interface TestRunResultModalProps {
  open: boolean;
  result: RunResult | null;
  loading: boolean;
  onClose: () => void;
  onRerun?: () => void;
  /** 备选:跑这条记录时用的 method/url(用于 Request Tab 展示当时的请求) */
  requestInfo?: { method: string; url: string };
}

export default function TestRunResultModal({
  open,
  result,
  loading,
  onClose,
  onRerun,
  requestInfo,
}: TestRunResultModalProps) {
  return (
    <ConfigProvider theme={{ algorithm: antdTheme.darkAlgorithm }}>
      <Modal
        open={open}
        onCancel={onClose}
        footer={null}
        width={960}
        centered
        destroyOnHidden
        title={null}
        closable={false}
        styles={{
          mask: { backdropFilter: "blur(2px)" },
          body: { padding: 0 },
        }}
      >
        <div className="trm-shell" style={{ background: MONITOR_BG, color: "#E2E8F0", borderRadius: 12 }}>
          <header className="trm-head">
            <ResultBadge loading={loading} result={result} />
            {result && <MethodPill method={result.method} size="md" />}
            <span className="trm-head__url mono">{result?.target_url ?? (loading ? "请求中..." : "—")}</span>
            {result && (
              <Tag color={result.status < 400 ? "green" : "red"} style={{ margin: 0, fontFamily: MONO }}>
                {result.status} {result.status_text}
              </Tag>
            )}
            {result && <span className="trm-head__dur">{result.duration_ms} ms</span>}
            {onRerun && (
              <Button
                type="text"
                icon={<ReloadOutlined />}
                onClick={onRerun}
                style={{ marginLeft: "auto", color: "#94A3B8" }}
              >
                重跑
              </Button>
            )}
            <Button type="text" onClick={onClose} style={{ color: "#94A3B8" }}>
              ✕
            </Button>
          </header>

          {loading && (
            <div style={{ padding: 60, textAlign: "center" }}>
              <Spin />
              <div style={{ marginTop: 12, color: "#94A3B8", fontSize: 12 }}>正在向 {result?.target_url ?? "目标"} 发起请求…</div>
            </div>
          )}

          {!loading && result && !result.ok && (
            <Alert
              type="error"
              showIcon
              message="请求失败"
              description={result.error}
              style={{ margin: 16 }}
            />
          )}

          {!loading && result && result.ok && (
            <Tabs
              className="trm-tabs"
              defaultActiveKey="body"
              items={[
                {
                  key: "body",
                  label: "Body",
                  children: result.body ? (
                    <CodeBlock text={result.body} maxHeight={520} dark collapseDepth={2} />
                  ) : (
                    <EmptyDark>响应体为空</EmptyDark>
                  ),
                },
                {
                  key: "headers",
                  label: `Headers (${result.headers?.length ?? 0})`,
                  children:
                    result.headers && result.headers.length > 0 ? (
                      <div style={{ padding: "0 20px 20px" }}>
                        <HeaderTable headers={result.headers} />
                      </div>
                    ) : (
                      <EmptyDark>无响应头</EmptyDark>
                    ),
                },
                {
                  key: "request",
                  label: "Request",
                  children: (
                    <div style={{ padding: "12px 20px 20px" }}>
                      <Descriptions
                        size="small"
                        column={1}
                        bordered
                        styles={{
                          label: { width: 120, color: "#94A3B8", background: "#0B1220" },
                          content: { background: "#0F172A" },
                        }}
                        items={[
                          { key: "method", label: "Method", children: <span className="mono">{result.method}</span> },
                          { key: "url", label: "Target URL", children: <span className="mono" style={{ wordBreak: "break-all" }}>{result.target_url}</span> },
                          ...(requestInfo ? [{ key: "src", label: "原请求 URL", children: <span className="mono" style={{ wordBreak: "break-all" }}>{requestInfo.method} {requestInfo.url}</span> }] : []),
                          { key: "dur", label: "Duration", children: <span className="mono">{result.duration_ms} ms</span> },
                        ]}
                      />
                    </div>
                  ),
                },
              ]}
            />
          )}
        </div>
      </Modal>
    </ConfigProvider>
  );
}

function ResultBadge({ loading, result }: { loading: boolean; result: RunResult | null }) {
  if (loading) {
    return (
      <Badge
        status="processing"
        text={<span style={{ color: "#94A3B8", fontSize: 12, fontFamily: MONO }}>RUNNING…</span>}
      />
    );
  }
  if (!result) {
    return (
      <Badge
        status="default"
        text={<span style={{ color: "#94A3B8", fontSize: 12, fontFamily: MONO }}>—</span>}
      />
    );
  }
  if (!result.ok) {
    return (
      <Badge
        status="error"
        text={<span style={{ color: "#FCA5A5", fontSize: 12, fontFamily: MONO }}>RUN FAILED</span>}
      />
    );
  }
  return (
    <Badge
      status="success"
      text={
        <span style={{ color: "#6EE7B7", fontSize: 12, fontFamily: MONO, display: "inline-flex", alignItems: "center", gap: 4 }}>
          <ThunderboltOutlined /> RUN OK
        </span>
      }
    />
  );
}

function HeaderTable({ headers }: { headers: KV[] }) {
  const active = headers.filter((h) => h.key);
  if (active.length === 0) return <EmptyDark>无响应头</EmptyDark>;
  return (
    <Descriptions
      size="small"
      column={1}
      bordered
      styles={{
        label: { width: 200, color: "#94A3B8", background: "#0B1220" },
        content: { background: "#0F172A" },
      }}
      items={active.map((kv, i) => ({
        key: String(i),
        label: <span className="mono" style={{ color: "#22D3EE" }}>{kv.key}</span>,
        children: <span className="mono" style={{ wordBreak: "break-all" }}>{kv.value}</span>,
      }))}
    />
  );
}

function EmptyDark({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: 40, textAlign: "center", color: "#64748B", fontSize: 12 }}>{children}</div>;
}
