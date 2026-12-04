import { Button, Dropdown, type MenuProps } from "antd";
import { DownOutlined, UserOutlined } from "@ant-design/icons";

import type { Person } from "@/types";

/**
 * PersonDropdown —— 卡片上「人员」的下拉切换器。
 * 点开后列出所有人员 + 一个「不指定」项;选中即调用 onChange。
 */
interface PersonDropdownProps {
  people: Person[];
  value: number | null;
  onChange: (personId: number | null) => Promise<void> | void;
  /** true 时禁用(在 loading 阶段) */
  disabled?: boolean;
}

const NONE_KEY = "__none__";

export default function PersonDropdown({ people, value, onChange, disabled }: PersonDropdownProps) {
  const current = people.find((p) => p.id === value);
  // 卡片上只显示姓名(用户要求 — 工号信息在「人员管理」里可看)。
  const label = current ? current.name : "指定人员";

  const items: MenuProps["items"] = [
    {
      key: NONE_KEY,
      label: <span style={{ color: "#94A3B8" }}>不指定</span>,
    },
    { type: "divider" as const },
    ...people.map((p) => ({
      key: String(p.id),
      label: p.name,
    })),
  ];

  const handleClick: MenuProps["onClick"] = ({ key }) => {
    if (key === NONE_KEY) {
      if (value !== null) void onChange(null);
      return;
    }
    const id = Number(key);
    if (id !== value) void onChange(id);
  };

  return (
    <Dropdown
      menu={{
        items,
        selectable: true,
        selectedKeys: value != null ? [String(value)] : [],
        onClick: handleClick,
      }}
      trigger={["click"]}
      disabled={disabled}
    >
      <Button
        type="text"
        size="small"
        icon={<UserOutlined />}
        disabled={disabled}
        style={{ padding: "0 6px", height: 24, fontSize: 12 }}
      >
        {label} <DownOutlined style={{ fontSize: 9, marginLeft: 2 }} />
      </Button>
    </Dropdown>
  );
}
