import { Button, Checkbox, Form, Input } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";

import type { KV } from "@/types";
import { MONO } from "@/theme";

/**
 * KvList —— Postman 式键值参数编辑器,基于 antd Form.List。
 *
 * 每行:启用勾选框 + 参数名 + 参数值 + 删除按钮;底部「添加一行」。
 * 直接挂在外层 Form 的某个数组字段名(name)上,值形如 [{key,value,enabled}]。
 * 用于 query / headers / body(KV 模式)。
 *
 * 可选 isRowVisible 钩子:返回 false 时该行渲染为占位 hidden div,
 * Form.List 索引保持稳定,但视觉上隐藏。
 */
interface KvListProps {
  name: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  isRowVisible?: (kv: KV, index: number) => boolean;
}

export default function KvList({
  name,
  keyPlaceholder = "参数名",
  valuePlaceholder = "参数值",
  isRowVisible,
}: KvListProps) {
  // 把 watch 上提到父级一次。Row 内部不再独立 watch,避免每个 Row 都订阅整个数组。
  const arr = Form.useWatch(name) as KV[] | undefined;
  return (
    <Form.List name={name}>
      {(fields, { add, remove }) => (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {fields.map((field) => (
            <Row
              key={field.key}
              field={field}
              row={arr?.[field.name]}
              remove={remove}
              keyPlaceholder={keyPlaceholder}
              valuePlaceholder={valuePlaceholder}
              isRowVisible={isRowVisible}
            />
          ))}
          <Button
            type="dashed"
            onClick={() => add({ key: "", value: "", enabled: true })}
            icon={<PlusOutlined />}
            block
          >
            添加一行
          </Button>
        </div>
      )}
    </Form.List>
  );
}

interface RowProps {
  field: { key: React.Key; name: number };
  /** 该行当前值(由 KvList 统一 watch 后传入);undefined 表示行还没注册。 */
  row: KV | undefined;
  remove: (idx: number) => void;
  keyPlaceholder: string;
  valuePlaceholder: string;
  isRowVisible?: (kv: KV, index: number) => boolean;
}

function Row({ field, row, remove, keyPlaceholder, valuePlaceholder, isRowVisible }: RowProps) {
  // 关键:Row 永远 mount,只切 display:none/flex。
  // 不可用 conditional return 不同类型(hidden div vs Row),否则 Form.Item 反复 mount/unmount,
  // 触发 antd Form 内部重连,导致整张 form 下方区域视觉上"闪"。
  const visible =
    !isRowVisible || isRowVisible(row ?? { key: "", value: "", enabled: true }, field.name);
  return (
    <div
      style={{
        display: visible ? "flex" : "none",
        gap: 8,
        alignItems: "center",
      }}
    >
      <Form.Item
        name={[field.name, "enabled"]}
        valuePropName="checked"
        style={{ margin: 0, flex: "0 0 32px" }}
      >
        <Checkbox />
      </Form.Item>
      <Form.Item name={[field.name, "key"]} style={{ margin: 0, flex: "0 0 30%" }}>
        <Input placeholder={keyPlaceholder} style={{ fontFamily: MONO }} />
      </Form.Item>
      <Form.Item name={[field.name, "value"]} style={{ margin: 0, flex: 1 }}>
        <Input placeholder={valuePlaceholder} style={{ fontFamily: MONO }} />
      </Form.Item>
      <Button
        type="text"
        danger
        icon={<DeleteOutlined />}
        onClick={() => remove(field.name)}
        aria-label="删除该行"
      />
    </div>
  );
}
