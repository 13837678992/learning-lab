import { METHOD_PILL_COLOR } from "@/theme";

/**
 * MethodPill —— HTTP 方法的彩色小药丸。
 * 卡片 / 详情弹窗 / 测试运行结果里复用,保持颜色一致。
 */
interface MethodPillProps {
  method: string;
  /** 详情/结果里用稍大一号 */
  size?: "sm" | "md";
}

export default function MethodPill({ method, size = "sm" }: MethodPillProps) {
  const color = METHOD_PILL_COLOR[method] ?? "#64748B";
  const padding = size === "md" ? "3px 10px" : "2px 8px";
  const fontSize = size === "md" ? 12 : 11;
  return (
    <span
      className="method-pill"
      style={{
        background: color,
        padding,
        fontSize,
      }}
    >
      {method}
    </span>
  );
}
