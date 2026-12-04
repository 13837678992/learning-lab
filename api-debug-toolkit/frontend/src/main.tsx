import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as AntApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
// React 19 兼容补丁:让 antd v5 的静态方法(message/Modal 等)在 React 19 下正常工作。
import "@ant-design/v5-patch-for-react-19";

import App from "@/App";
import { appTheme } from "@/theme";
import "antd/dist/reset.css"; // antd 基础重置
import "@/styles/index.css";

/**
 * 前端入口。
 * 层级:ConfigProvider(主题/中文)→ antd App(提供 message/notification 上下文)→ 业务 App。
 */
const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("找不到 #root 挂载点,请检查 index.html");

createRoot(rootEl).render(
  <StrictMode>
    <ConfigProvider theme={appTheme} locale={zhCN}>
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
);
