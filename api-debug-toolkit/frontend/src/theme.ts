import type { ThemeConfig } from "antd";

/**
 * Ant Design 主题配置 —— 渐变现代风。
 *
 * 设计取向(由 UI/UX Pro Max「渐变现代风」方案确定):
 *   - 主色:青蓝 #0891B2;辅色:紫 #6366F1(用于渐变终点)。
 *   - Sider:深色渐变;Header:白色顶部品牌彩带。
 *   - 卡片默认阴影极轻,hover 时切到青色调阴影。
 *   - 字体:Fira Sans(正文)/ Fira Code(代码、URL、参数)。
 *
 * 换肤只改这里;组件不写死颜色,统一用 antd token。
 */
export const appTheme: ThemeConfig = {
  token: {
    colorPrimary: "#0891B2",
    colorInfo: "#0EA5E9",
    colorSuccess: "#10B981",
    colorWarning: "#F59E0B",
    colorError: "#EF4444",
    colorBgLayout: "#F8FAFC",
    colorBorder: "#E2E8F0",
    borderRadius: 8,
    fontFamily: "'Fira Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
    fontSize: 14,
  },
  components: {
    Layout: {
      headerBg: "#ffffff",
      headerHeight: 56,
      bodyBg: "#F8FAFC",
      siderBg: "#0F172A", // 渐变在 CSS 中实现,token 只兜底
    },
    Menu: {
      darkItemBg: "#0F172A",
      darkItemSelectedBg: "#0891B2",
    },
    Card: {
      borderRadiusLG: 12,
      paddingLG: 20,
    },
    Button: {
      borderRadius: 8,
      controlHeight: 36,
    },
    Tag: {
      borderRadiusSM: 16,
    },
  },
};

/** 主色青→紫对角渐变(主按钮、品牌彩带)。 */
export const GRADIENT_PRIMARY = "linear-gradient(135deg, #0891B2 0%, #6366F1 100%)";
/** 主按钮 hover 时方向反转。 */
export const GRADIENT_PRIMARY_HOVER = "linear-gradient(315deg, #0891B2 0%, #6366F1 100%)";
/** 琥珀渐变(已修复 Tag)。 */
export const GRADIENT_WARNING = "linear-gradient(135deg, #F59E0B 0%, #FB923C 100%)";
/** 绿色渐变(已验证 Tag)。 */
export const GRADIENT_SUCCESS = "linear-gradient(135deg, #10B981 0%, #34D399 100%)";
/** Sider 深色渐变。 */
export const GRADIENT_SIDER = "linear-gradient(180deg, #0F172A 0%, #1E293B 100%)";
/** Header 顶部品牌彩带。 */
export const GRADIENT_BRAND_BAR = "linear-gradient(90deg, #0891B2 0%, #6366F1 100%)";

/** 卡片默认阴影。 */
export const SHADOW_CARD = "0 1px 3px rgba(15,23,42,0.04), 0 1px 2px rgba(15,23,42,0.06)";
/** 卡片 hover 阴影(青色调)。 */
export const SHADOW_CARD_HOVER =
  "0 8px 24px rgba(8,145,178,0.12), 0 4px 8px rgba(8,145,178,0.08)";

/** 等宽字体栈,用于 URL / 参数 / 代码展示。 */
export const MONO = "'Fira Code', ui-monospace, SFMono-Regular, Menlo, monospace";

/** HTTP 方法的展示色(给 MethodPill 用,卡片 / 详情 / 测试结果三处共享)。 */
export const METHOD_PILL_COLOR: { [method: string]: string } = {
  GET: "#0EA5E9",     // sky
  POST: "#10B981",    // green
  PUT: "#F59E0B",     // amber
  PATCH: "#A855F7",   // purple
  DELETE: "#EF4444",  // red
  HEAD: "#64748B",    // slate
  OPTIONS: "#64748B",
};

/** 卡片左侧「状态色条」渐变,按 status 分。 */
export const STATUS_GRADIENT: { [k: string]: string } = {
  open: "linear-gradient(180deg, #94A3B8 0%, #CBD5E1 100%)",
  fixed: "linear-gradient(180deg, #F59E0B 0%, #FB923C 100%)",
  verified: "linear-gradient(180deg, #10B981 0%, #34D399 100%)",
};

/** 「显示器」式深色背景,用于 TestRunResultModal。 */
export const MONITOR_BG = "linear-gradient(180deg, #0B1220 0%, #0F172A 100%)";
