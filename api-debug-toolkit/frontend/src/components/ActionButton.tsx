import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Button } from "antd";
import type { ButtonProps } from "antd";

/**
 * ActionButton —— 带「loading → 对勾(已完成)」微交互的按钮。
 *
 * 状态机:idle → loading(转圈)→ success(画对勾)→ idle / 随父级卸载。
 *  - mode="reset"(如「运行」):成功打勾停留片刻后回到原始态。
 *  - mode="vanish"(如「修复」「已验证」):成功打勾后,按钮通常随卡片状态变更被卸载;
 *    onDone 在打勾动画结束后触发,父组件此时再切换状态(让对勾先播完再消失)。
 *
 * 参考 UX:状态机单值管理 + SVG stroke-dashoffset 描边对勾,动画 200–500ms,
 * 尊重 prefers-reduced-motion(在 motion.css 里降级)。
 */
type Phase = "idle" | "loading" | "success";

interface ActionButtonProps {
  /** 核心异步操作:resolve 视为成功,reject 视为失败。 */
  onAction: () => Promise<void>;
  /** vanish 模式下,对勾播完后触发(父组件在此提交状态变更 / 刷新)。 */
  onDone?: () => void;
  /** 失败时回调(展示错误提示);ActionButton 会自行复位到 idle。 */
  onError?: (e: unknown) => void;
  /** "reset" 成功后回到原始;"vanish" 成功后保持对勾直到卸载。默认 "reset"。 */
  mode?: "reset" | "vanish";
  /** 对勾停留时长,默认 700ms。 */
  successHoldMs?: number;
  /** 正常态图标。 */
  icon?: ReactNode;
  children?: ReactNode;

  size?: ButtonProps["size"];
  type?: ButtonProps["type"];
  ghost?: boolean;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;
}

/** 内联对勾 SVG,描边动画由 motion.css 的 .action-check-path 驱动。 */
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden style={{ display: "inline-block", verticalAlign: "-0.125em" }}>
      <path
        className="action-check-path"
        d="M4 12.5l5 5 11-11"
        fill="none"
        stroke="#10B981"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function ActionButton({
  onAction,
  onDone,
  onError,
  mode = "reset",
  successHoldMs = 700,
  icon,
  children,
  ...btn
}: ActionButtonProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleClick() {
    if (phase !== "idle") return;
    setPhase("loading");
    try {
      await onAction();
      setPhase("success");
      timerRef.current = window.setTimeout(() => {
        if (mode === "reset") setPhase("idle");
        onDone?.();
      }, successHoldMs);
    } catch (e) {
      setPhase("idle");
      onError?.(e);
    }
  }

  const showCheck = phase === "success";
  return (
    <Button
      {...btn}
      icon={showCheck ? <CheckIcon /> : icon}
      loading={phase === "loading"}
      disabled={btn.disabled || phase !== "idle"}
      onClick={handleClick}
    >
      {children}
    </Button>
  );
}
