import { useMemo, useState } from "react";
import { Button, Checkbox, Input, Segmented, Select, Space, Typography } from "antd";
import {
  CaretDownOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";

import JsonCodeEditor, { parseJson, type JsonParseResult } from "@/components/JsonCodeEditor";
import type { BodyMode, KV } from "@/types";
import { MONO } from "@/theme";

interface BodyParamsEditorProps {
  bodyMode: BodyMode;
  bodyRaw: string;
  bodyParams: KV[];
  onBodyModeChange: (next: BodyMode) => void;
  onBodyRawChange: (next: string) => void;
  onBodyParamsChange: (next: KV[]) => void;
  jsonHeight?: number;
  jsonMinHeight?: number;
}

type JsonKind = "object" | "array" | "string" | "number" | "boolean" | "null";

const KIND_OPTIONS: { label: string; value: JsonKind }[] = [
  { label: "对象", value: "object" },
  { label: "数组", value: "array" },
  { label: "文本", value: "string" },
  { label: "数字", value: "number" },
  { label: "布尔", value: "boolean" },
  { label: "空值", value: "null" },
];

export default function BodyParamsEditor({
  bodyMode,
  bodyRaw,
  bodyParams,
  onBodyModeChange,
  onBodyRawChange,
  onBodyParamsChange,
  jsonHeight = 430,
  jsonMinHeight,
}: BodyParamsEditorProps) {
  const parsedBody = useMemo(() => parseJson(bodyRaw), [bodyRaw]);
  const hasFlatBodyParams = hasAnyKV(bodyParams);

  function updateBodyJson(next: unknown) {
    onBodyRawChange(JSON.stringify(next, null, 2));
  }

  return (
    <>
      <Segmented
        size="small"
        value={bodyMode}
        onChange={(v) => onBodyModeChange(v as BodyMode)}
        options={[
          { label: "JSON", value: "raw" },
          { label: "KV 表单", value: "kv" },
        ]}
        style={{ marginBottom: 8 }}
      />

      {bodyMode === "raw" ? (
        <JsonCodeEditor
          value={bodyRaw}
          onChange={onBodyRawChange}
          height={jsonHeight}
          minHeight={jsonMinHeight ?? jsonHeight}
        />
      ) : parsedBody.status === "valid" || !hasFlatBodyParams ? (
        <StructuredBodyEditor parsed={parsedBody} onChange={updateBodyJson} />
      ) : (
        <VerticalKvList items={bodyParams} onChange={onBodyParamsChange} />
      )}
    </>
  );
}

export function shouldSaveFlatBodyParams(bodyMode: BodyMode, bodyRaw: string, bodyParams: KV[]): boolean {
  return bodyMode === "kv" && parseJson(bodyRaw).status !== "valid" && hasAnyKV(bodyParams);
}

function StructuredBodyEditor({ parsed, onChange }: { parsed: JsonParseResult; onChange: (next: unknown) => void }) {
  if (parsed.status === "invalid") {
    return <pre className="param-edit-json-error">{parsed.error}</pre>;
  }
  return (
    <div className="param-tree-editor">
      <JsonTreeEditor value={parsed.status === "valid" ? parsed.value : {}} onChange={onChange} root />
    </div>
  );
}

function JsonTreeEditor({
  value,
  onChange,
  root = false,
}: {
  value: unknown;
  onChange: (next: unknown) => void;
  root?: boolean;
}) {
  const kind = kindOf(value);
  function addRootChild() {
    if (kind === "object") onChange(addObjectEntry(asPlainObject(value)));
    if (kind === "array") onChange([...(Array.isArray(value) ? value : []), ""]);
  }
  return (
    <div className={root ? "param-tree-root" : "param-tree-node"}>
      {root && (
        <div className="param-tree-rootbar">
          <Space size={8}>
            <Typography.Text className="param-edit-subtitle">根类型</Typography.Text>
            <Select
              size="small"
              value={kind}
              options={KIND_OPTIONS}
              onChange={(next) => onChange(defaultForKind(next, value))}
              style={{ width: 120 }}
            />
          </Space>
          {(kind === "object" || kind === "array") && (
            <Button size="small" icon={<PlusOutlined />} onClick={addRootChild}>
              {kind === "object" ? "新增字段" : "新增项"}
            </Button>
          )}
        </div>
      )}
      {kind === "object" && <ObjectEditor value={asPlainObject(value)} onChange={onChange} />}
      {kind === "array" && <ArrayEditor value={Array.isArray(value) ? value : []} onChange={onChange} />}
      {kind !== "object" && kind !== "array" && <PrimitiveEditor value={value} onChange={onChange} />}
    </div>
  );
}

function ObjectEditor({
  value,
  onChange,
}: {
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const entries = Object.entries(value);
  return (
    <div className="param-tree-node">
      {entries.length === 0 && (
        <div className="param-tree-empty">
          <span>空对象</span>
          <Button size="small" icon={<PlusOutlined />} onClick={() => onChange(addObjectEntry(value))}>
            新增字段
          </Button>
        </div>
      )}
      {entries.map(([key, child], index) => (
        <ObjectEntryRow
          key={`${index}-${key}`}
          objectValue={value}
          entryKey={key}
          entryValue={child}
          index={index}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

function ObjectEntryRow({
  objectValue,
  entryKey,
  entryValue,
  index,
  onChange,
}: {
  objectValue: Record<string, unknown>;
  entryKey: string;
  entryValue: unknown;
  index: number;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const childKind = kindOf(entryValue);
  const complex = childKind === "object" || childKind === "array";
  return (
    <div className="param-tree-row">
      <div className={`param-tree-row__head${complex ? "" : " param-tree-row__head--primitive"}`}>
        <Input
          value={entryKey}
          onChange={(e) => onChange(renameObjectKey(objectValue, index, e.target.value))}
          placeholder="字段名"
          style={{ fontFamily: MONO }}
        />
        <Select
          value={childKind}
          options={KIND_OPTIONS}
          onChange={(next) => onChange(setObjectValue(objectValue, entryKey, defaultForKind(next, entryValue)))}
        />
        {!complex && (
          <div className="param-tree-row__inline-value">
            <PrimitiveEditor
              value={entryValue}
              onChange={(next) => onChange(setObjectValue(objectValue, entryKey, next))}
            />
          </div>
        )}
        <div className="param-tree-row__actions">
          {complex && (
            <Button
              type="text"
              icon={collapsed ? <CaretRightOutlined /> : <CaretDownOutlined />}
              aria-label={collapsed ? "展开" : "折叠"}
              title={collapsed ? "展开" : "折叠"}
              onClick={() => setCollapsed((v) => !v)}
            />
          )}
          <Button
            type="text"
            icon={<PlusOutlined />}
            aria-label="新增同级字段"
            title="新增同级字段"
            onClick={() => onChange(insertObjectEntryAfter(objectValue, index))}
          />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            aria-label="删除字段"
            title="删除字段"
            onClick={() => onChange(deleteObjectKey(objectValue, entryKey))}
          />
        </div>
      </div>
      {complex && !collapsed && (
        <div className="param-tree-row__body">
          <JsonTreeEditor value={entryValue} onChange={(next) => onChange(setObjectValue(objectValue, entryKey, next))} />
        </div>
      )}
    </div>
  );
}

function ArrayEditor({ value, onChange }: { value: unknown[]; onChange: (next: unknown[]) => void }) {
  return (
    <div className="param-tree-node">
      {value.length === 0 && (
        <div className="param-tree-empty">
          <span>空数组</span>
          <Button size="small" icon={<PlusOutlined />} onClick={() => onChange([""])}>
            新增项
          </Button>
        </div>
      )}
      {value.map((child, index) => (
        <ArrayItemRow key={index} arrayValue={value} itemValue={child} index={index} onChange={onChange} />
      ))}
    </div>
  );
}

function ArrayItemRow({
  arrayValue,
  itemValue,
  index,
  onChange,
}: {
  arrayValue: unknown[];
  itemValue: unknown;
  index: number;
  onChange: (next: unknown[]) => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const childKind = kindOf(itemValue);
  const complex = childKind === "object" || childKind === "array";
  return (
    <div className="param-tree-row">
      <div
        className={`param-tree-row__head param-tree-row__head--array${complex ? "" : " param-tree-row__head--primitive"}`}
      >
        <span className="param-tree-array-index">#{index + 1}</span>
        <Select
          value={childKind}
          options={KIND_OPTIONS}
          onChange={(next) => onChange(setArrayValue(arrayValue, index, defaultForKind(next, itemValue)))}
        />
        {!complex && (
          <div className="param-tree-row__inline-value">
            <PrimitiveEditor value={itemValue} onChange={(next) => onChange(setArrayValue(arrayValue, index, next))} />
          </div>
        )}
        <div className="param-tree-row__actions">
          {complex && (
            <Button
              type="text"
              icon={collapsed ? <CaretRightOutlined /> : <CaretDownOutlined />}
              aria-label={collapsed ? "展开" : "折叠"}
              title={collapsed ? "展开" : "折叠"}
              onClick={() => setCollapsed((v) => !v)}
            />
          )}
          <Button
            type="text"
            icon={<PlusOutlined />}
            aria-label="新增同级项"
            title="新增同级项"
            onClick={() => onChange(insertArrayItemAfter(arrayValue, index))}
          />
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            aria-label="删除数组项"
            title="删除数组项"
            onClick={() => onChange(arrayValue.filter((_, i) => i !== index))}
          />
        </div>
      </div>
      {complex && !collapsed && (
        <div className="param-tree-row__body">
          <JsonTreeEditor value={itemValue} onChange={(next) => onChange(setArrayValue(arrayValue, index, next))} />
        </div>
      )}
    </div>
  );
}

function PrimitiveEditor({ value, onChange }: { value: unknown; onChange: (next: unknown) => void }) {
  const kind = kindOf(value);
  if (kind === "number") {
    return (
      <Input
        type="number"
        value={Number.isFinite(value) ? String(value) : "0"}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        style={{ fontFamily: MONO }}
      />
    );
  }
  if (kind === "boolean") {
    return (
      <Segmented
        size="small"
        value={value ? "true" : "false"}
        onChange={(next) => onChange(next === "true")}
        options={[
          { label: "true", value: "true" },
          { label: "false", value: "false" },
        ]}
      />
    );
  }
  if (kind === "null") {
    return <Input value="null" disabled style={{ fontFamily: MONO }} />;
  }
  return (
    <Input.TextArea
      value={typeof value === "string" ? value : String(value ?? "")}
      autoSize={{ minRows: 1, maxRows: 6 }}
      onChange={(e) => onChange(e.target.value)}
      style={{ fontFamily: MONO }}
    />
  );
}

function VerticalKvList({ items, onChange }: { items: KV[]; onChange: (next: KV[]) => void }) {
  const rows = normalizeKV(items);
  return (
    <div className="param-flat-kv-list">
      {rows.map((row, index) => (
        <div className="param-flat-kv-row" key={index}>
          <div className="param-flat-kv-row__head">
            <Typography.Text className="param-edit-subtitle">参数 {index + 1}</Typography.Text>
            <Space size={6}>
              <Checkbox checked={row.enabled} onChange={(e) => onChange(setKvValue(rows, index, { enabled: e.target.checked }))}>
                启用
              </Checkbox>
              <Button
                type="text"
                icon={<PlusOutlined />}
                aria-label="新增参数"
                title="新增参数"
                onClick={() => onChange(insertKvAfter(rows, index))}
              />
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label="删除参数"
                title="删除参数"
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </Space>
          </div>
          <Space.Compact style={{ width: "100%" }}>
            <Input
              value={row.key}
              placeholder="字段名"
              style={{ width: "42%", fontFamily: MONO }}
              onChange={(e) => onChange(setKvValue(rows, index, { key: e.target.value }))}
            />
            <Input
              value={row.value}
              placeholder="字段值"
              style={{ width: "58%", fontFamily: MONO }}
              onChange={(e) => onChange(setKvValue(rows, index, { value: e.target.value }))}
            />
          </Space.Compact>
        </div>
      ))}
      {rows.length === 0 && (
        <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={() => onChange([{ key: "", value: "", enabled: true }])} block>
          新增参数
        </Button>
      )}
    </div>
  );
}

function hasAnyKV(items: KV[] | undefined): boolean {
  return (items ?? []).some((item) => !!item?.key || !!item?.value);
}

function normalizeKV(items: KV[] | undefined): KV[] {
  return (items ?? []).map((item) => ({
    key: item?.key ?? "",
    value: item?.value ?? "",
    enabled: item?.enabled !== false,
  }));
}

function setKvValue(rows: KV[], index: number, patch: Partial<KV>): KV[] {
  return rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
}

function insertKvAfter(rows: KV[], index: number): KV[] {
  const next = [...rows];
  next.splice(index + 1, 0, { key: "", value: "", enabled: true });
  return next;
}

function kindOf(value: unknown): JsonKind {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  if (isPlainObject(value)) return "object";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return "string";
}

function defaultForKind(kind: JsonKind, current?: unknown): unknown {
  if (kind === "object") return isPlainObject(current) ? current : {};
  if (kind === "array") return Array.isArray(current) ? current : [];
  if (kind === "number") return typeof current === "number" && Number.isFinite(current) ? current : 0;
  if (kind === "boolean") return typeof current === "boolean" ? current : false;
  if (kind === "null") return null;
  return typeof current === "string" ? current : current == null ? "" : String(current);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asPlainObject(value: unknown): Record<string, unknown> {
  return isPlainObject(value) ? value : {};
}

function addObjectEntry(obj: Record<string, unknown>): Record<string, unknown> {
  return { ...obj, [nextObjectKey(obj)]: "" };
}

function insertObjectEntryAfter(obj: Record<string, unknown>, index: number): Record<string, unknown> {
  const keyToAdd = nextObjectKey(obj);
  const next: Record<string, unknown> = {};
  Object.entries(obj).forEach(([key, value], i) => {
    next[key] = value;
    if (i === index) next[keyToAdd] = "";
  });
  return next;
}

function renameObjectKey(obj: Record<string, unknown>, index: number, nextKey: string): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  Object.entries(obj).forEach(([key, value], i) => {
    next[i === index ? nextKey : key] = value;
  });
  return next;
}

function setObjectValue(obj: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  return { ...obj, [key]: value };
}

function deleteObjectKey(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  const next = { ...obj };
  delete next[key];
  return next;
}

function setArrayValue(arr: unknown[], index: number, value: unknown): unknown[] {
  return arr.map((item, i) => (i === index ? value : item));
}

function insertArrayItemAfter(arr: unknown[], index: number): unknown[] {
  const next = [...arr];
  next.splice(index + 1, 0, "");
  return next;
}

function nextObjectKey(obj: Record<string, unknown>): string {
  let i = 1;
  while (`field${i}` in obj) i += 1;
  return `field${i}`;
}
