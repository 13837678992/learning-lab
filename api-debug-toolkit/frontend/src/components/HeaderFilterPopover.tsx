import { Checkbox, Empty, Space, Typography } from "antd";

import type { KV } from "@/types";

/**
 * HeaderFilterPopover —— 「Header 参数」展开浮层。
 * 列出当前所有 header key 的复选框;勾选 = 在表单里展开可编辑,未勾选仍随表单保存。
 * lockedKey(配置的默认参数名,如 Token)始终勾选且不可取消。
 */
interface HeaderFilterPopoverProps {
  /** 当前表单里的 header 列表(原始 KV) */
  headers: KV[];
  /** 已展开的 key 集合 */
  activeKeys: string[];
  /** 锁定始终展开的 key(配置的默认参数名) */
  lockedKey?: string;
  onChange: (next: string[]) => void;
}

export default function HeaderFilterPopover({ headers, activeKeys, lockedKey, onChange }: HeaderFilterPopoverProps) {
  const allKeys = uniq(headers.map((h) => h.key).filter((k) => !!k));
  if (allKeys.length === 0) {
    return (
      <div style={{ width: 240 }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="还没有 header"
          style={{ padding: "8px 0" }}
        />
      </div>
    );
  }
  const lockedLower = (lockedKey ?? "").toLowerCase();
  const isLocked = (k: string) => !!lockedLower && k.toLowerCase() === lockedLower;
  const activeSet = new Set(activeKeys);

  return (
    <div style={{ width: 260 }}>
      <Typography.Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 8 }}>
        勾选要在表单里展开编辑的 header,未勾选仍会保存。
      </Typography.Text>
      <Space direction="vertical" size={4} style={{ width: "100%" }}>
        {allKeys.map((k) => {
          const locked = isLocked(k);
          const checked = locked || activeSet.has(k);
          return (
            <Checkbox
              key={k}
              checked={checked}
              disabled={locked}
              onChange={(e) => {
                const next = new Set(activeKeys);
                if (e.target.checked) next.add(k);
                else next.delete(k);
                onChange(Array.from(next));
              }}
              style={{ fontSize: 12 }}
            >
              <span className="mono">{k}</span>
              {locked && <Typography.Text type="secondary" style={{ fontSize: 11 }}>（默认）</Typography.Text>}
            </Checkbox>
          );
        })}
      </Space>
    </div>
  );
}

function uniq<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}
