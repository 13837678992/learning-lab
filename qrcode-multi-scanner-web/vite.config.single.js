import { defineConfig, mergeConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import base from './vite.config.js'

/**
 * 单 HTML 自包含版本：JS / CSS / 内联 Worker / base64 wasm 全部内联进一个 index.html。
 * 由 scripts/build.mjs 调用，输出到 dist-single/ 后再复制到 dist/single.html。
 */
const stripManifestAndFavicon = () => ({
  name: 'strip-external-head-links',
  transformIndexHtml(html) {
    // 单文件版不带外部 manifest / 图标文件，避免对本地不存在路径的引用
    return html
      .replace(/\s*<link\s+rel="manifest"[^>]*>/i, '')
      .replace(/\s*<link\s+rel="(?:apple-touch-)?icon"[^>]*>/i, '')
  },
})

export default mergeConfig(
  base,
  defineConfig({
    plugins: [stripManifestAndFavicon(), viteSingleFile({ removeViteModuleLoader: true })],
    build: {
      outDir: 'dist-single',
      emptyOutDir: true,
      assetsInlineLimit: 100000000,
      cssCodeSplit: false,
      target: 'es2020',
    },
  }),
)
