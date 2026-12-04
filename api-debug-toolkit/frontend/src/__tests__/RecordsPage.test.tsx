import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfigProvider, App as AntApp } from "antd";
import zhCN from "antd/locale/zh_CN";
import "@ant-design/v5-patch-for-react-19";

import RecordsPage from "@/pages/RecordsPage";
import { ERROR_RECORDS, MISSING_RECORDS, PEOPLE } from "./_fixtures";

function renderPage(overrides: Partial<React.ComponentProps<typeof RecordsPage>> = {}) {
  const props: React.ComponentProps<typeof RecordsPage> = {
    people: PEOPLE,
    errorRecords: ERROR_RECORDS,
    missingRecords: MISSING_RECORDS,
    reload: vi.fn(),
    lastSyncedAt: Date.now(),
    seenMap: {},
    recentIds: new Set<number>(),
    onStatusChange: vi.fn(),
    onDelete: vi.fn(),
    onUpdatePerson: vi.fn(),
    headerParamName: "Token",
    quickAddText: null,
    onConsumedQuickAdd: vi.fn(),
    personFilterId: "all",
    onPersonFilterChange: vi.fn(),
    onOpenMessage: vi.fn(),
    onOpenPeople: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
  return render(
    <ConfigProvider locale={zhCN}>
      <AntApp>
        <RecordsPage {...props} />
      </AntApp>
    </ConfigProvider>,
  );
}

describe("RecordsPage", () => {
  it("默认激活「接口报错」Tab,显示对应卡片", () => {
    renderPage();
    // Tab 计数
    expect(screen.getByText(/接口报错 \(2-2\)/)).toBeInTheDocument();
    expect(screen.getByText(/接口未做 \(1-1\)/)).toBeInTheDocument();
    // 显示 error 记录的 url(在 code 元素里,可能带 query)
    expect(screen.getByText(/\/api\/users/)).toBeInTheDocument();
    expect(screen.getByText(/\/api\/login/)).toBeInTheDocument();
    // 不显示 missing 记录
    expect(screen.queryByText("GET /api/orders/export")).not.toBeInTheDocument();
  });

  it("切换到「接口未做」Tab,显示对应卡片", async () => {
    renderPage();
    await userEvent.click(screen.getByText(/接口未做/));
    expect(await screen.findByText("GET /api/orders/export")).toBeInTheDocument();
    // 退出动画 ~150ms:等到不再存在
    await waitFor(() => {
      expect(screen.queryByText(/\/api\/users/)).not.toBeInTheDocument();
    });
  });

  it("状态过滤:选「待处理」后只显示 open 记录", async () => {
    renderPage();
    // 工具栏有两个 Select(状态、人员),第一个是状态
    const selects = screen.getAllByRole("combobox");
    const statusSelect = selects[0];
    await userEvent.click(statusSelect);
    const option = await screen.findByTitle("待处理");
    await userEvent.click(option);
    expect(await screen.findByText(/\/api\/users/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/\/api\/login/)).not.toBeInTheDocument();
    });
  });

  it("搜索过滤:输入「login」只显示包含的记录", async () => {
    renderPage();
    const search = screen.getByPlaceholderText("搜索 URL / 接口名 / 备注 / 标题");
    await userEvent.type(search, "login");
    // 等 debounce 200ms
    await new Promise((r) => setTimeout(r, 250));
    expect(await screen.findByText(/\/api\/login/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/\/api\/users/)).not.toBeInTheDocument();
    });
  });

  it("卡片上有「编辑」按钮", () => {
    renderPage();
    const editButtons = screen.getAllByRole("button", { name: /编辑/ });
    // 至少有 2 个 error 卡片,每个一个编辑按钮(可能还有其他编辑文本)
    expect(editButtons.length).toBeGreaterThanOrEqual(2);
  });

  it("卡片上有「运行」和「返回值」按钮(error 卡片)", () => {
    renderPage();
    // 2 个 error 卡片,每个有 1 个「运行」+ 1 个「返回值」按钮
    // accessible name 含图标前缀(thunderbolt/file-text),用 substring 匹配
    expect(screen.getAllByRole("button", { name: /运行/ }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: /返回值/ }).length).toBeGreaterThanOrEqual(2);
  });

  it("工具栏显示「按人员过滤」下拉", () => {
    renderPage();
    // PEOPLE 里有 2 个,加「全部人员」= 3 个 label
    expect(screen.getAllByText(/全部人员/)[0]).toBeInTheDocument();
  });
});
