import { useEffect, useMemo, useState } from "react";
import { App, Form, Modal, Typography } from "antd";

import BodyParamsEditor, { shouldSaveFlatBodyParams } from "@/components/BodyParamsEditor";
import KvList from "@/components/KeyValueEditor";
import { parseJson } from "@/components/JsonCodeEditor";
import { ApiError, updateRecord } from "@/api/client";
import type { BodyMode, KV, Record as ApiRecord } from "@/types";

interface ParameterEditModalProps {
  open: boolean;
  record: ApiRecord;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

interface ParameterFormValues {
  query: KV[];
}

export default function ParameterEditModal({ open, record, onClose, onSaved }: ParameterEditModalProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<ParameterFormValues>();
  const [bodyMode, setBodyMode] = useState<BodyMode>("raw");
  const [bodyRaw, setBodyRaw] = useState("");
  const [bodyParams, setBodyParams] = useState<KV[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    form.setFieldsValue({ query: cloneKV(record.query ?? []) });
    setBodyMode(record.body_mode || "raw");
    setBodyRaw(record.body_raw ?? "");
    setBodyParams(cloneKV(record.body_params ?? []));
  }, [form, open, record]);

  const parsedBody = useMemo(() => parseJson(bodyRaw), [bodyRaw]);

  async function handleSave() {
    setSaving(true);
    try {
      const values = await form.validateFields();
      if (bodyMode === "raw" && parsedBody.status === "invalid") {
        message.error("Body 不是有效 JSON,请修正后再保存");
        return;
      }
      const saveAsFlatKV = shouldSaveFlatBodyParams(bodyMode, bodyRaw, bodyParams);

      await updateRecord(record.id, {
        query: normalizeKV(values.query),
        body_mode: saveAsFlatKV ? "kv" : "raw",
        body_raw: saveAsFlatKV ? "" : bodyRaw,
        body_params: saveAsFlatKV ? normalizeKV(bodyParams) : [],
      });
      message.success("参数已保存");
      await onSaved();
    } catch (e) {
      if (e instanceof ApiError) message.error(e.message);
      else if (!isAntdValidationError(e)) message.error("保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="编辑参数"
      open={open}
      width={1180}
      okText="保存"
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => void handleSave()}
      onCancel={onClose}
      destroyOnHidden
      styles={{ body: { paddingRight: 8 } }}
    >
      <Form<ParameterFormValues> form={form} layout="vertical">
        <section className="param-edit-section">
          <Typography.Text className="param-edit-title">Query 参数</Typography.Text>
          <KvList name="query" />
        </section>

        <section className="param-edit-section">
          <div className="param-edit-title-row">
            <Typography.Text className="param-edit-title">Body 参数</Typography.Text>
          </div>
          <BodyParamsEditor
            bodyMode={bodyMode}
            bodyRaw={bodyRaw}
            bodyParams={bodyParams}
            onBodyModeChange={setBodyMode}
            onBodyRawChange={setBodyRaw}
            onBodyParamsChange={setBodyParams}
            jsonHeight={430}
          />
        </section>
      </Form>
    </Modal>
  );
}

function cloneKV(items: KV[]): KV[] {
  return items.map((item) => ({ key: item.key ?? "", value: item.value ?? "", enabled: item.enabled !== false }));
}

function normalizeKV(items: KV[] | undefined): KV[] {
  return (items ?? []).map((item) => ({
    key: item?.key ?? "",
    value: item?.value ?? "",
    enabled: item?.enabled !== false,
  }));
}

function isAntdValidationError(e: unknown): boolean {
  return typeof e === "object" && e !== null && "errorFields" in e;
}
