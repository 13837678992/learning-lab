import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Vite 配置
// 文档:https://vite.dev/config/
//
// 本项目核心约定:前端不单独起开发服务器对外用,而是「构建后交给 Go 后端」。
// 因此这里把构建产物目录指向后端的 web/dist。
export default defineConfig({
  plugins: [react()],

  // base: 资源引用使用相对根路径。前端被后端挂在网站根路径 "/" 下提供,
  // 用 "/" 即可;若将来改为挂在子路径(如 /app/),把这里改成 "/app/"。
  base: "/",

  resolve: {
    alias: {
      // 用 "@" 指向 src,导入更清爽:import x from "@/api/client"
      "@": path.resolve(__dirname, "src"),
    },
  },

  build: {
    // ★ 关键:构建产物直接输出到后端的静态目录。
    //   这样 `npm run build` 之后,Go 后端(从磁盘读取该目录)无需重启
    //   即可提供最新前端,符合「打包后部署到后端」的工作流。
    outDir: "../backend/web/dist",
    // 每次构建前清空输出目录,避免旧的 hash 文件残留。
    emptyOutDir: true,
    // 生成 sourcemap 方便开发期排查;正式分发可改为 false。
    sourcemap: true,
  },

  // ── 可选:本地纯前端调试用的 dev server ──
  // 需求是「不设置前端开发环境」,默认走构建流程。
  // 但若临时想用 Vite 热更新调试,`npm run dev` 会起在 5173,
  // 下面的 proxy 把 /api 转发到 Go 后端(默认 8888),避免跨域。
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:8888",
        changeOrigin: true,
      },
    },
  },

  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/__tests__/setup.ts"],
  },
});
