import { useEffect, useMemo, useRef, useState } from "react";
import { QuestionCircleOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Popover,
  Select,
  Space,
  Tooltip,
  Typography,
} from "antd";
import { SettingOutlined, ThunderboltOutlined } from "@ant-design/icons";

import KvList from "@/components/KeyValueEditor";
import HeaderFilterPopover from "@/components/HeaderFilterPopover";
import BodyParamsEditor, { shouldSaveFlatBodyParams } from "@/components/BodyParamsEditor";
import { parseJson } from "@/components/JsonCodeEditor";
import { createRecord, parseRequest, updateRecord, ApiError } from "@/api/client";
import type { BodyMode, KV, Person, Record as ApiRecord } from "@/types";
import { MONO } from "@/theme";
import { stripOrigin, stripQuery } from "@/lib/url";
import { buildDefaultTitle } from "@/lib/format";
import { toFetch } from "@/lib/exporters";

/**
 * ErrorRecordForm —— 「接口报错」新增 / 编辑弹窗(Ant Design Form)。
 *
 * 关键功能:
 *  1. 顶部「粘贴解析」:把 F12 复制的 fetch/curl/url 粘进去,调 /api/parse 自动回填表单;
 *     URL 自动 stripOrigin(去掉 scheme + host:port,只留 path+query)。
 *  2. 人员下拉(可不选)+「携带该人员IP」勾选(默认勾选,取消则测试运行用前端IP);
 *  3. query/headers 用 Postman 式键值(KvList);body 支持「原始 / 表单(KV)」双模式;
 *  4. Header 参数的「⚙ 设置」按钮:勾选需要在表单里编辑的 header key;
 *  5. 编辑模式:传入 initialRecord → 标题变「编辑 · 接口报错」,保存走 updateRecord;
 *  6. 剪贴板流程:initialPaste 触发后自动填入粘贴框并自动解析一次。
 *
 * 表单字段名与后端 Record 字段一一对应,提交时补上 category 等固定值。
 */
interface ErrorRecordFormProps {
  open: boolean;
  people: Person[];
  /** 编辑模式:为 undefined 时为「新增」 */
  initialRecord?: ApiRecord;
  /** 打开时自动填入粘贴框并自动解析(剪贴板监听) */
  initialPaste?: string;
  /** 默认显示的 header 参数名(配置设置里设的,一般 Token) */
  headerParamName: string;
  onClose: () => void;
  /** 新建成功后回调,带后端返回的 record id(用于防 WS 回声闪自己的卡片)。 */
  onSubmitted: (createdId: number) => void;
  /** 编辑成功后回调,带被编辑的 record id(同上)。 */
  onUpdated?: (updatedId: number) => void;
}

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

interface FormValues {
  title: string;
  person_id?: number;
  carry_person_ip: boolean;
  method: string;
  url: string;
  query: KV[];
  headers: KV[];
  body_mode: BodyMode;
  body_raw: string;
  body_params: KV[];
}

const INITIAL: Partial<FormValues> = {
  carry_person_ip: true,
  method: "GET",
  body_mode: "raw",
  query: [],
  headers: [],
  body_params: [],
};

function recordToForm(r: ApiRecord): Partial<FormValues> {
  return {
    title: r.title ?? "",
    person_id: r.person_id ?? undefined,
    carry_person_ip: r.carry_person_ip,
    method: r.method,
    // URL 字段只放纯 URL — query 由专门的 KV 输入框管理,避免双份拼接
    url: stripQuery(r.url),
    query: r.query ?? [],
    headers: r.headers ?? [],
    body_mode: r.body_mode,
    body_raw: r.body_raw ?? "",
    body_params: r.body_params ?? [],
  };
}

export default function ErrorRecordForm({
  open,
  people,
  initialRecord,
  initialPaste,
  headerParamName,
  onClose,
  onSubmitted,
  onUpdated,
}: ErrorRecordFormProps) {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  // 编辑模式:粘贴框显示原 record 的 fetch 字符串(toFetch),用户能看到上次的内容,
  // 也可重新粘新的覆盖。新增模式:空字符串,等用户粘。
  const [pasteText, setPasteText] = useState<string>(() =>
    initialRecord ? toFetch(initialRecord) : "",
  );
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bodyModeState, setBodyModeState] = useState<BodyMode>("raw");
  const [bodyRawState, setBodyRawState] = useState("");
  const [bodyParamsState, setBodyParamsState] = useState<KV[]>([]);
  // activeHeaderKeys:在表单里「展开可编辑」的 header key 集合。
  // 默认只展开配置的参数名(如 Token);其它从粘贴/编辑带来的 header 默认折叠(仍会保存)。
  const [activeHeaderKeys, setActiveHeaderKeys] = useState<string[]>([]);
  // baselineKeys:本次解析/编辑「带进来」的 header key,用于区分用户后来手动加的(后者默认展开)。
  const baselineKeysRef = useRef<Set<string>>(new Set());

  const mode = initialRecord ? "edit" : "create";

  // 监听字段,驱动联动 UI。
  const personId = Form.useWatch("person_id", form);
  const headers: KV[] = Form.useWatch("headers", form) ?? [];

  /** 配置参数名匹配(大小写不敏感) */
  const matchesConfigured = (key: string) =>
    !!key && !!headerParamName && key.toLowerCase() === headerParamName.toLowerCase();

  /** 设定「基线」与默认展开项:基线 = 这批带进来的全部 key;默认展开 = 配置参数名命中的 key。 */
  function seedHeaderVisibility(hs: KV[]) {
    const keys = hs.map((h) => h.key).filter((k): k is string => !!k);
    baselineKeysRef.current = new Set(keys);
    setActiveHeaderKeys(keys.filter((k) => matchesConfigured(k)));
  }

  function setBodyState(mode: BodyMode | undefined, raw: string | undefined, params: KV[] | undefined) {
    setBodyModeState(mode || "raw");
    setBodyRawState(raw ?? "");
    setBodyParamsState(cloneKV(params ?? []));
  }

  // 用户后来手动新增/输入的 header key(不在基线里)→ 自动展开,避免输入后立刻被隐藏。
  useEffect(() => {
    const baseline = baselineKeysRef.current;
    const newlyTyped = headers
      .map((h) => h.key)
      .filter((k): k is string => !!k && !baseline.has(k));
    if (newlyTyped.length === 0) return;
    setActiveHeaderKeys((prev) => {
      const set = new Set(prev);
      let changed = false;
      for (const k of newlyTyped) {
        if (!set.has(k)) {
          set.add(k);
          changed = true;
        }
      }
      return changed ? Array.from(set) : prev;
    });
  }, [headers]);

  // 打开时重置/回填表单
  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initialRecord) {
      form.setFieldsValue(recordToForm(initialRecord));
      seedHeaderVisibility(initialRecord.headers ?? []);
      setBodyState(initialRecord.body_mode, initialRecord.body_raw, initialRecord.body_params);
    } else {
      form.resetFields();
      baselineKeysRef.current = new Set();
      setActiveHeaderKeys([]);
      setBodyState("raw", "", []);
    }
    setPasteText("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, initialRecord?.id]);

  // 自动解析(剪贴板监听)
  useEffect(() => {
    if (!open || !initialPaste) return;
    let cancelled = false;
    setPasteText(initialPaste);
    (async () => {
      setParsing(true);
      try {
        const r = await parseRequest(initialPaste);
        if (cancelled) return;
        form.setFieldsValue({
          method: r.method || "GET",
          // URL 字段只放纯 URL — query 在专门的字段里(下方 query KV);
          // 否则 URL 里带一份 query、下方又有一份,提交时会出现双份拼接。
          url: stripQuery(stripOrigin(r.url)),
          query: r.query ?? [],
          headers: r.headers ?? [],
        });
        setBodyState(r.body_mode || "raw", r.body_raw, r.body_params);
        const keys2 = r.headers ?? [];
        seedHeaderVisibility(keys2);
        message.success(`已按 ${r.format.toUpperCase()} 格式解析并填充`);
      } catch (e) {
        if (cancelled) return;
        message.error(e instanceof ApiError ? `解析失败:${e.message}` : "解析失败");
      } finally {
        if (!cancelled) setParsing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPaste]);

  async function handleParse() {
    if (!pasteText.trim()) return;
    setParsing(true);
    try {
      const r = await parseRequest(pasteText);
      form.setFieldsValue({
        method: r.method || "GET",
        // 同 initialPaste 流程:URL 字段去 query,query 由下方专门字段承载
        url: stripQuery(stripOrigin(r.url)),
        query: r.query ?? [],
        headers: r.headers ?? [],
      });
      setBodyState(r.body_mode || "raw", r.body_raw, r.body_params);
      seedHeaderVisibility(r.headers ?? []);
      message.success(`已按 ${r.format.toUpperCase()} 格式解析并填充`);
    } catch (e) {
      message.error(e instanceof ApiError ? `解析失败:${e.message}` : "解析失败");
    } finally {
      setParsing(false);
    }
  }

  async function handleFinish(values: FormValues) {
    setSaving(true);
    try {
      if (bodyModeState === "raw" && parseJson(bodyRawState).status === "invalid") {
        message.error("Body 不是有效 JSON,请修正后再保存");
        return;
      }
      const saveAsFlatKV = shouldSaveFlatBodyParams(bodyModeState, bodyRawState, bodyParamsState);
      const payload: Omit<ApiRecord, "id" | "created_at" | "updated_at" | "last_run" | "message_count"> = {
        category: "error",
        // 没填标题就自动拼一个(method + url 截断),卡片上始终能看到东西
        title: (values.title ?? "").trim() || buildDefaultTitle(values.method, values.url),
        person_id: values.person_id ?? null,
        carry_person_ip: values.carry_person_ip,
        // response / preview 字段前端已不展示,但 NewRecord 类型要求齐全,带空字符串
        response: "",
        preview: "",
        method: values.method,
        // 兜底:用户手动在 URL 里贴了 "?xxx" 时也剥掉,保持单一真实源(query 字段)
        url: stripQuery(values.url.trim()),
        query: values.query ?? [],
        headers: values.headers ?? [],
        body_mode: saveAsFlatKV ? "kv" : "raw",
        body_raw: saveAsFlatKV ? "" : bodyRawState,
        body_params: saveAsFlatKV ? normalizeKV(bodyParamsState) : [],
        missing_name: "",
        status: initialRecord?.status ?? "open",
      };
      if (mode === "edit" && initialRecord) {
        await updateRecord(initialRecord.id, payload);
        message.success("已更新");
        onUpdated?.(initialRecord.id);
      } else {
        const created = await createRecord(payload);
        message.success("已保存");
        onSubmitted(created.id);
      }
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  const headerIsVisible = useMemo(() => {
    const set = new Set(activeHeaderKeys);
    return (kv: KV) => !kv.key || matchesConfigured(kv.key) || set.has(kv.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHeaderKeys, headerParamName]);

  return (
    <Modal
      title={mode === "edit" ? "编辑 · 接口报错" : "新增 · 接口报错"}
      open={open}
      width={840}
      okText={mode === "edit" ? "保存修改" : "保存"}
      cancelText="取消"
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={onClose}
      destroyOnHidden
      styles={{ body: { maxHeight: "68vh", overflowY: "auto", paddingRight: 8 } }}
    >
      {/* 1) 粘贴解析(永远显示;编辑模式用 toFetch 把当前 record 拼成 fetch 字符串,
         让用户看到原值也能重粘/重解析) */}
      <div
        style={{
          background: "#f0f9ff",
          border: "1px solid #bae6fd",
          borderRadius: 8,
          padding: 12,
          marginBottom: 16,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <Typography.Text strong>从 F12 粘贴</Typography.Text>
          <Tooltip
            title={
              <div style={{ lineHeight: 1.6 }}>
                支持 Chrome「Copy as fetch」「Copy as cURL」或纯 URL。
                <br />
                粘贴后点「解析并填充」自动回填下方字段。
                <br />
                接口地址会自动去掉 IP+端口,只保留路径和查询参数。
              </div>
            }
          >
            <QuestionCircleOutlined style={{ color: "#0891B2", cursor: "help" }} />
          </Tooltip>
        </div>
        <Input.TextArea
          rows={3}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={`fetch("https://api.example.com/users?id=1", { ... });`}
          style={{ fontFamily: MONO, fontSize: 13 }}
        />
        <Button
          type="primary"
          ghost
          icon={<ThunderboltOutlined />}
          onClick={handleParse}
          loading={parsing}
          disabled={!pasteText.trim()}
          style={{ marginTop: 8 }}
        >
          解析并填充
        </Button>
      </div>

      <Form<FormValues> form={form} layout="vertical" initialValues={INITIAL} onFinish={handleFinish}>
        {/* 标题(可选) */}
        <Form.Item label="标题(可选)" name="title" extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>给这条记录起个名字,会显示在卡片 URL 上方</Typography.Text>}>
          <Input placeholder="例如:用户列表 500 报错" maxLength={80} />
        </Form.Item>

        {/* 2) 人员 + 携带 IP */}
        <Space size="large" align="start" style={{ display: "flex", flexWrap: "wrap" }}>
          <Form.Item label="人员(可不选)" name="person_id" style={{ minWidth: 240 }}>
            <Select
              allowClear
              placeholder="不指定"
              options={people.map((p) => ({
                value: p.id,
                label: p.ip ? `${p.name} (${p.ip})` : p.name,
              }))}
            />
          </Form.Item>
          <Form.Item label="测试运行目标 IP" name="carry_person_ip" valuePropName="checked">
            <Checkbox disabled={personId == null}>
              携带该人员 IP <Typography.Text type="secondary">(取消则用「前端IP」)</Typography.Text>
            </Checkbox>
          </Form.Item>
        </Space>

        {/* 3) 方法 + 地址 */}
        <Form.Item label="接口地址" required>
          <Space.Compact style={{ display: "flex" }}>
            <Form.Item name="method" noStyle>
              <Select style={{ width: 110 }} options={METHODS.map((m) => ({ value: m, label: m }))} />
            </Form.Item>
            <Form.Item
              name="url"
              noStyle
              rules={[{ required: true, message: "请填写接口地址" }]}
            >
              <Input
                placeholder="/api/users 或 https://host/api/users"
                style={{ fontFamily: MONO }}
              />
            </Form.Item>
          </Space.Compact>
        </Form.Item>

        {/* 4) query */}
        <Form.Item label="Query 参数">
          <KvList name="query" />
        </Form.Item>

        {/* 5) body */}
        <Form.Item label="Body 参数">
          <BodyParamsEditor
            bodyMode={bodyModeState}
            bodyRaw={bodyRawState}
            bodyParams={bodyParamsState}
            onBodyModeChange={setBodyModeState}
            onBodyRawChange={setBodyRawState}
            onBodyParamsChange={setBodyParamsState}
            jsonHeight={300}
            jsonMinHeight={260}
          />
        </Form.Item>

        {/* 6) headers — 带设置按钮(默认只展开配置的参数名,其它折叠) */}
        <Form.Item
          label={
            <Space size={4}>
              <span>Header 参数</span>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                (默认只显示「{headerParamName || "Token"}」,其它已折叠仍会保存)
              </Typography.Text>
              <Popover
                trigger="click"
                placement="rightTop"
                content={
                  <HeaderFilterPopover
                    headers={headers}
                    activeKeys={activeHeaderKeys}
                    lockedKey={headerParamName}
                    onChange={setActiveHeaderKeys}
                  />
                }
              >
                <Button type="text" size="small" icon={<SettingOutlined />}>
                  展开更多
                </Button>
              </Popover>
            </Space>
          }
        >
          <KvList name="headers" keyPlaceholder="Header 名" valuePlaceholder="Header 值" isRowVisible={headerIsVisible} />
        </Form.Item>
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
