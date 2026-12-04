import { Button, Descriptions, Modal, Space, Tabs, Tag, Typography } from "antd";
import { EditOutlined, ThunderboltOutlined } from "@ant-design/icons";

import CodeBlock from "@/components/CodeBlock";
import MethodPill from "@/components/MethodPill";
import type { KV, Record, Status } from "@/types";
import { formatRelativeTime, truncate } from "@/lib/format";

/**
 * RecordDetailModal —— 卡片「查看详情」对应的只读弹窗。
 * 顶部 hero(状态 + 方法 + URL),下方三个 Tab:请求 / 响应 / 备注。
 * 底部「编辑」「测试运行」两个动作。
 */
interface RecordDetailModalProps {
  open: boolean;
  record: Record | null;
  personName?: string;
  onClose: () => void;
  onEdit: (r: Record) => void;
  onRun: (r: Record) => void;
  onRunning?: boolean;
}

const STATUS_TAG: { [k in Status]: { color: string; text: string; cls?: string } } = {
  open: { color: "default", text: "待处理" },
  fixed: { color: "gold", text: "已修复", cls: "status-tag-amber" },
  verified: { color: "green", text: "已验证", cls: "status-tag-green" },
};

export default function RecordDetailModal({
  open,
  record,
  personName,
  onClose,
  onEdit,
  onRun,
  onRunning,
}: RecordDetailModalProps) {
  if (!record) {
    return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden />;
  }
  const isError = record.category === "error";
  const st = STATUS_TAG[record.status] ?? STATUS_TAG.open;
  const heroText = isError ? record.url || "(未填地址)" : record.missing_name || "(未填接口)";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={920}
      destroyOnHidden
      title={null}
      closable={false}
      styles={{ body: { padding: 0, maxHeight: "78vh", overflow: "auto" } }}
    >
      <header className="rdm-head">
        <Tag
          className={st.cls}
          color={st.cls ? undefined : st.color}
          style={{ margin: 0, fontSize: 12 }}
        >
          {st.text}
        </Tag>
        {isError && <MethodPill method={record.method} size="md" />}
        <span className="rdm-head__url mono">{heroText}</span>
        <Button type="text" onClick={onClose} style={{ marginLeft: "auto" }}>
          ✕
        </Button>
      </header>

      {record.title && (
        <div className="rdm-title">
          <span className="rdm-title__chip">标题</span>
          {record.title}
        </div>
      )}

      <div className="rdm-meta">
        {personName && <span>人员:{personName}</span>}
        <span>创建:{new Date(record.created_at).toLocaleString()}</span>
        <span>更新:{formatRelativeTime(record.updated_at)}</span>
      </div>

      <Tabs
        className="rdm-tabs"
        defaultActiveKey="request"
        items={
          isError
            ? [
                {
                  key: "request",
                  label: "请求",
                  children: (
                    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
                      <KvSection title="Query" items={record.query} />
                      <KvSection title="Headers" items={record.headers} />
                      {record.body_mode === "kv" ? (
                        <KvSection title="Body(表单)" items={record.body_params} />
                      ) : (
                        record.body_raw && (
                          <div>
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              Body
                            </Typography.Text>
                            <div style={{ marginTop: 4 }}>
                              <CodeBlock text={record.body_raw} maxHeight={300} />
                            </div>
                          </div>
                        )
                      )}
                    </Space>
                  ),
                },
                {
                  key: "response",
                  label: "响应",
                  children: record.response ? (
                    <CodeBlock text={record.response} maxHeight={520} />
                  ) : (
                    <Typography.Text type="secondary">暂无响应内容</Typography.Text>
                  ),
                },
                {
                  key: "note",
                  label: "备注",
                  children: record.preview ? (
                    <CodeBlock text={record.preview} maxHeight={520} />
                  ) : (
                    <Typography.Text type="secondary">暂无备注</Typography.Text>
                  ),
                },
              ]
            : [
                {
                  key: "note",
                  label: "备注",
                  children: record.preview ? (
                    <CodeBlock text={record.preview} maxHeight={520} />
                  ) : (
                    <Typography.Text type="secondary">暂无备注</Typography.Text>
                  ),
                },
              ]
        }
      />

      <footer className="rdm-foot">
        <Button onClick={onClose}>关闭</Button>
        <Button icon={<EditOutlined />} onClick={() => onEdit(record)}>
          编辑
        </Button>
        {isError && (
          <Button
            type="primary"
            className="btn-primary-gradient"
            icon={<ThunderboltOutlined />}
            loading={onRunning}
            onClick={() => onRun(record)}
          >
            测试运行
          </Button>
        )}
      </footer>
    </Modal>
  );
}

function KvSection({ title, items }: { title: string; items: KV[] }) {
  const active = items.filter((kv) => kv.key);
  return (
    <div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {title}
        {active.length > 0 && (
          <Typography.Text type="secondary" style={{ fontSize: 11, marginLeft: 6 }}>
            ({active.length})
          </Typography.Text>
        )}
      </Typography.Text>
      {active.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {" "}
          无
        </Typography.Text>
      ) : (
        <Descriptions
          size="small"
          column={1}
          bordered
          style={{ marginTop: 4 }}
          styles={{ label: { width: 180 } }}
          items={active.map((kv, i) => ({
            key: i,
            label: (
              <span
                className="mono"
                style={{
                  textDecoration: kv.enabled ? "none" : "line-through",
                  color: kv.enabled ? undefined : "#94A3B8",
                }}
              >
                {kv.key}
              </span>
            ),
            children: <span className="mono">{truncate(kv.value, 200)}</span>,
          }))}
        />
      )}
    </div>
  );
}
