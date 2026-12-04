import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfigProvider, App as AntApp } from "antd";
import zhCN from "antd/locale/zh_CN";
import "@ant-design/v5-patch-for-react-19";

// mock 后端 client,避免 fetch
vi.mock("@/api/client", async () => {
  const actual = await vi.importActual<typeof import("@/api/client")>("@/api/client");
  return {
    ...actual,
    listPeople: vi.fn().mockResolvedValue([]),
    listRecords: vi.fn().mockResolvedValue([]),
    getSettings: vi.fn().mockResolvedValue({ frontend_ip: "" }),
    getWhoami: vi.fn().mockResolvedValue({ ip: "", person: null }),
  };
});

import App from "@/App";

describe("App 弹窗触发(按钮挪到 RecordsPage Tab 行右侧)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("点「人员管理」按钮弹出 PeopleModal", async () => {
    render(
      <ConfigProvider locale={zhCN}>
        <AntApp>
          <App />
        </AntApp>
      </ConfigProvider>,
    );
    // 等 RecordsPage 加载完(Tab 出现 = RecordsPage 已渲染;按钮挪到 Tab 行右侧)
    await screen.findByRole("tab", { name: /接口报错/ });
    await userEvent.click(screen.getByRole("button", { name: /人员管理/ }));
    // Modal 标题出现
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("人员管理", { selector: ".ant-modal-title" })).toBeInTheDocument();
  });

  it("点「配置设置」按钮弹出 SettingsModal", async () => {
    render(
      <ConfigProvider locale={zhCN}>
        <AntApp>
          <App />
        </AntApp>
      </ConfigProvider>,
    );
    await screen.findByRole("tab", { name: /接口报错/ });
    await userEvent.click(screen.getByRole("button", { name: /配置设置/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("配置设置", { selector: ".ant-modal-title" })).toBeInTheDocument();
  });
});
