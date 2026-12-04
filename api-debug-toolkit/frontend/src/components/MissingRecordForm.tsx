import { useEffect, useState } from "react";
import { App, Form, Input, Modal, Select } from "antd";

import { createRecord, updateRecord, ApiError } from "@/api/client";
import type { Person, Record as ApiRecord } from "@/types";
import { truncate } from "@/lib/format";

/**
 * MissingRecordForm —— 「接口未做」新增 / 编辑弹窗。
 *
 * v3:支持编辑模式(传 initialRecord)。新增走 createRecord,编辑走 updateRecord。
 * 之前缺编辑模式导致「接口未做」卡片点编辑误开「接口报错」表单,本次修复。
 */
interface MissingRecordFormProps {
  open: boolean;
  people: Person[];
  /** 编辑模式:为 undefined 时为「新增」 */
  initialRecord?: ApiRecord;
  onClose: () => void;
  /** 新建/编辑成功后回调,带 record id(用于防 WS 回声闪自己的卡片)。 */
  onSubmitted: (id: number) => void;
}

interface FormValues {
  missing_name: string;
  person_id?: number;
  preview?: string;
}

export default function MissingRecordForm({
  open,
  people,
  initialRecord,
  onClose,
  onSubmitted,
}: MissingRecordFormProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const isEdit = !!initialRecord;

  // 打开时回填(编辑)或清空(新增)。用 open + initialRecord.id 作依赖,切换记录也刷新。
  useEffect(() => {
    if (!open) return;
    if (initialRecord) {
      form.setFieldsValue({
        missing_name: initialRecord.missing_name,
        person_id: initialRecord.person_id ?? undefined,
        preview: initialRecord.preview ?? "",
      });
    } else {
      form.resetFields();
    }
  }, [open, initialRecord, form]);

  async function handleFinish(values: FormValues) {
    setSaving(true);
    try {
      if (isEdit && initialRecord) {
        // 编辑:只 PATCH 这几个字段(其余字段后端按未出现保持原值)
        await updateRecord(initialRecord.id, {
          missing_name: values.missing_name.trim(),
          person_id: values.person_id ?? null,
          preview: values.preview ?? "",
        });
        message.success("已保存");
        onSubmitted(initialRecord.id);
      } else {
        // 没填标题就拿 missing_name 截断作默认(用户能看到内容,不至于一片空白)
        const defaultTitle = truncate(`缺失:${values.missing_name.trim()}`, 40);
        const created = await createRecord({
          category: "missing",
          missing_name: values.missing_name.trim(),
          person_id: values.person_id ?? null,
          preview: values.preview ?? "",
          title: defaultTitle,
          // 类别二用不到的字段给默认值。
          carry_person_ip: false,
          method: "GET",
          url: "",
          query: [],
          headers: [],
          body_mode: "raw",
          body_raw: "",
          body_params: [],
          response: "",
          status: "open",
        });
        message.success("已保存");
        onSubmitted(created.id);
      }
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? "编辑 · 接口未做" : "新增 · 接口未做"}
      open={open}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" onFinish={handleFinish}>
        <Form.Item
          label="缺失的接口"
          name="missing_name"
          rules={[{ required: true, message: "请填写缺失的接口" }]}
        >
          <Input placeholder="如 GET /api/orders/{id} 或 订单详情接口" autoFocus />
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
        <Form.Item label="备注(可选)" name="preview">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
