import { useEffect, useState } from "react";
import { App, Form, Input, Modal, Select, Typography } from "antd";
import { ThunderboltOutlined } from "@ant-design/icons";

import { createRecord, parseRequest, ApiError } from "@/api/client";
import type { Person } from "@/types";
import { stripOrigin } from "@/lib/url";
import { MONO } from "@/theme";

/**
 * QuickAddModal —— 剪贴板监听到接口字符串后弹出的「快捷新增报错」弹窗。
 * 只让用户填:标题 + 选择人员;背后会解析剪贴板里的接口字符串并保存完整请求。
 * 用户可取消(不创建)。
 */
interface QuickAddModalProps {
  open: boolean;
  pasteText: string;
  people: Person[];
  onCancel: () => void;
  /** 新建成功后回调,带 record id(用于防 WS 回声闪自己的卡片)。 */
  onCreated: (id: number) => void;
}

interface QuickValues {
  title?: string;
  person_id?: number;
}

export default function QuickAddModal({ open, pasteText, people, onCancel, onCreated }: QuickAddModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<QuickValues>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) form.resetFields();
  }, [open, form]);

  async function handleOk() {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      // 解析剪贴板里的接口字符串
      const r = await parseRequest(pasteText);
      const created = await createRecord({
        category: "error",
        title: (values.title ?? "").trim(),
        person_id: values.person_id ?? null,
        carry_person_ip: true,
        method: r.method || "GET",
        url: stripOrigin(r.url),
        query: r.query ?? [],
        headers: r.headers ?? [],
        body_mode: r.body_mode || "raw",
        body_raw: r.body_raw ?? "",
        body_params: r.body_params ?? [],
        response: "",
        preview: "",
        missing_name: "",
        status: "open",
      });
      message.success("已快速新增报错");
      onCreated(created.id);
    } catch (e) {
      message.error(e instanceof ApiError ? `新增失败:${e.message}` : "新增失败");
    } finally {
      setSaving(false);
    }
  }

  // 预览前 120 字符,让用户确认是不是要的那条
  const preview = pasteText.trim().slice(0, 120);

  return (
    <Modal
      title={
        <span>
          <ThunderboltOutlined style={{ color: "#0891B2", marginRight: 6 }} />
          检测到接口,快速新增报错?
        </span>
      }
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      okText="快速添加"
      cancelText="取消"
      confirmLoading={saving}
      okButtonProps={{ className: "btn-primary-gradient" }}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
        从剪贴板检测到一段接口字符串,确认后会自动解析并登记。地址会去掉 IP+端口。
      </Typography.Paragraph>
      <pre
        className="mono"
        style={{
          background: "#f5f7fa",
          borderRadius: 6,
          padding: 8,
          fontSize: 12,
          maxHeight: 80,
          overflow: "auto",
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          margin: "0 0 12px",
        }}
      >
        {preview}
        {pasteText.trim().length > 120 ? "…" : ""}
      </pre>

      <Form<QuickValues> form={form} layout="vertical">
        <Form.Item label="标题(可选)" name="title">
          <Input placeholder="例如:用户列表 500 报错" maxLength={80} autoFocus style={{ fontFamily: MONO }} />
        </Form.Item>
        <Form.Item label="人员(可不选)" name="person_id">
          <Select
            allowClear
            placeholder="不指定"
            options={people.map((p) => ({
              value: p.id,
              label: p.code ? `${p.name} (${p.code})` : p.name,
            }))}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
