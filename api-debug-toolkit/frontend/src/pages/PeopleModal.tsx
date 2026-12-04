import { useState } from "react";
import { App, Button, Form, Input, Modal, Popconfirm, Space, Table, Tooltip, Typography } from "antd";
import { CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";

import { createPerson, deletePerson, updatePerson, ApiError } from "@/api/client";
import type { Person } from "@/types";
import { MONO } from "@/theme";

/**
 * PeopleModal —— 人员管理弹窗。
 * 新增项:名称 / 工号 / IP 三个字段都必填。
 *  - 工号:全局唯一(后端校验),用于 ?code=xxx 分享链接;
 *  - IP:用于「测试运行」目标替换(可带端口,如 192.168.1.5:8080)。
 */
interface PeopleModalProps {
  open: boolean;
  people: Person[];
  onClose: () => void;
  reload: () => Promise<void>;
}

interface FormValues {
  name: string;
  code: string;
  ip: string;
}

export default function PeopleModal({ open, people, onClose, reload }: PeopleModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  // 行内编辑状态:editingId 是当前正在编辑的人员 id;同时只编辑一行
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<FormValues>({ name: "", code: "", ip: "" });
  const [editSaving, setEditSaving] = useState(false);

  function startEdit(p: Person) {
    setEditingId(p.id);
    setEditDraft({ name: p.name, code: p.code, ip: p.ip });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft({ name: "", code: "", ip: "" });
  }

  async function saveEdit() {
    if (editingId == null) return;
    setEditSaving(true);
    try {
      await updatePerson(editingId, {
        name: editDraft.name.trim(),
        ip: editDraft.ip.trim(),
        code: editDraft.code.trim(),
      });
      message.success("已保存");
      cancelEdit();
      await reload();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleAdd(values: FormValues) {
    setSaving(true);
    try {
      await createPerson(values.name.trim(), values.ip.trim(), values.code.trim());
      form.resetFields();
      message.success("已添加");
      await reload();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "新增失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    try {
      await deletePerson(id);
      message.success("已删除");
      await reload();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "删除失败");
    }
  }

  return (
    <Modal
      title="人员管理"
      open={open}
      onCancel={onClose}
      footer={null}
      width={820}
      destroyOnHidden
    >
      <Form form={form} layout="inline" onFinish={handleAdd} style={{ marginBottom: 16, rowGap: 8 }}>
        <Form.Item name="name" rules={[{ required: true, message: "请填写名称" }]}>
          <Input placeholder="名称" style={{ width: 160 }} />
        </Form.Item>
        <Form.Item name="code" rules={[{ required: true, message: "请填写工号" }]}>
          <Input placeholder="工号(必填,用于 ?code= 链接)" style={{ width: 220 }} />
        </Form.Item>
        <Form.Item
          name="ip"
          rules={[
            { required: true, message: "请填写 IP" },
            { pattern: /^[^\s]+$/, message: "IP 不能含空格" },
          ]}
        >
          <Input placeholder="IP(必填,192.168.1.5:8080)" style={{ width: 280, fontFamily: MONO }} />
        </Form.Item>
        <Form.Item>
          <Button className="btn-primary-gradient" htmlType="submit" icon={<PlusOutlined />} loading={saving}>
            添加
          </Button>
        </Form.Item>
      </Form>

      <Table<Person>
        rowKey="id"
        dataSource={people}
        pagination={false}
        locale={{ emptyText: "还没有人员,先在上方添加" }}
        columns={[
          {
            title: "名称",
            dataIndex: "name",
            render: (n: string, p) =>
              editingId === p.id ? (
                <Input
                  size="small"
                  value={editDraft.name}
                  autoFocus
                  onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                  onPressEnter={saveEdit}
                />
              ) : (
                n
              ),
          },
          {
            title: "工号",
            dataIndex: "code",
            width: 140,
            render: (c: string, p) =>
              editingId === p.id ? (
                <Input
                  size="small"
                  value={editDraft.code}
                  onChange={(e) => setEditDraft({ ...editDraft, code: e.target.value })}
                  onPressEnter={saveEdit}
                  style={{ fontFamily: MONO }}
                />
              ) : c ? (
                <span className="mono">{c}</span>
              ) : (
                <Typography.Text type="secondary">—</Typography.Text>
              ),
          },
          {
            title: "IP 地址",
            dataIndex: "ip",
            render: (ip: string, p) =>
              editingId === p.id ? (
                <Input
                  size="small"
                  value={editDraft.ip}
                  onChange={(e) => setEditDraft({ ...editDraft, ip: e.target.value })}
                  onPressEnter={saveEdit}
                  style={{ fontFamily: MONO }}
                />
              ) : ip ? (
                <span className="mono">{ip}</span>
              ) : (
                <Typography.Text type="secondary">未填</Typography.Text>
              ),
          },
          {
            title: "创建时间",
            dataIndex: "created_at",
            render: (t: string) => new Date(t).toLocaleString(),
          },
          {
            title: "操作",
            width: editingId != null ? 140 : 130,
            render: (_, p) =>
              editingId === p.id ? (
                <Space size={4}>
                  <Tooltip title="保存(回车)">
                    <Button
                      size="small"
                      type="primary"
                      icon={<CheckOutlined />}
                      loading={editSaving}
                      onClick={saveEdit}
                    />
                  </Tooltip>
                  <Tooltip title="取消">
                    <Button
                      size="small"
                      icon={<CloseOutlined />}
                      disabled={editSaving}
                      onClick={cancelEdit}
                    />
                  </Tooltip>
                </Space>
              ) : (
                <Space size={4}>
                  <Tooltip title="编辑">
                    <Button
                      size="small"
                      icon={<EditOutlined />}
                      disabled={editingId != null}
                      onClick={() => startEdit(p)}
                    />
                  </Tooltip>
                  <Popconfirm
                    title="确定删除该人员?"
                    onConfirm={() => handleDelete(p.id)}
                    okText="删除"
                    cancelText="取消"
                  >
                    <Button size="small" danger icon={<DeleteOutlined />} disabled={editingId != null} />
                  </Popconfirm>
                </Space>
              ),
          },
        ]}
      />
      <Space style={{ marginTop: 12 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          分享给某位后端的链接形如:<span className="mono">?code=1001</span>,打开后只显示他负责的记录。
        </Typography.Text>
      </Space>
    </Modal>
  );
}
