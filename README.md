# learning-lab
由 `weicheng` 维护的学习与实践项目集合。

## 目录
- [简介](#简介)
- [项目列表](#项目列表)
  - [前端工程](#前端工程)
  - [后端 & 微服务](#后端-微服务)
  - [全栈项目](#全栈项目)
  - [桌面应用 & 工具](#桌面应用-工具)
  - [AI & 数据](#ai-数据)
  - [其他](#其他)
- [使用说明](#使用说明)
- [贡献说明](#贡献说明)
- [许可证](#许可证)

## 简介
本仓库记录作者在前端、后端、桌面应用、AI 等多个方向上的学习与实践，涵盖 Java、TypeScript、Vue、React、Python、Go、Rust 等多种语言。子项目既包括独立的小练习，也包括完整的全栈应用和工具类项目。

## 项目列表

### 前端工程

| 子项目 | 说明 |
|---|---|
| `fmac-front` | 企业级微前端平台。Vue 2 + qiankun + pnpm workspace，含框架核心、路由、状态管理、请求、权限等公共能力层，目标支持未来向 Vue 3 / React / Vite 平滑演进。 |
| `fmac-front-main` | fmac-front 微前端平台的主应用基座与演示子应用，提供主布局和集成示例。 |
| `front-vue-study` | 基于 vue-pure-admin 精简版的 Vue 前端框架学习项目。 |
| `vueandreactcomponent` | Vue 与 React 组件化开发对比研究。 |
| `component-lab` | 跨框架组件实验项目，当前包含 Vue 2.7 + Vite 子项目，用于实践和对比不同框架的组件设计模式。 |
| `react-admin-antd-node` | 基于 React + Ant Design + Node（Koa + MySQL）的前后端分离管理后台，使用 IPv6 作为个人服务器。 |
| `router-title-jump` | VS Code 插件：通过中文标题、拼音、首字母、路径等多维度搜索，快速跳转到 Vue2/Vue3 路由对应的页面文件。基于 AST 解析，支持 3000+ 条路由 <2ms 搜索。 |

### 后端 & 微服务

| 子项目 | 说明 |
|---|---|
| `java` | Java 练习集合，包含 MinIO 对象存储、MyBatis-Plus、Knife4j 接口文档、Redis 缓存、租赁系统等多个子模块。 |
| `mybatis-study` | MyBatis 框架学习。 |
| `reactor-programming` | Java 响应式编程（Reactor）学习，含 Stream 与 Reactor 实践。 |
| `nginxManagement` | Nginx 可视化管理系统。前端 Vue 3 + Element Plus，后端 Go + Gin，支持代理配置管理、配置在线编辑/测试/重载、命令执行等功能。 |

### 全栈项目

| 子项目 | 说明 |
|---|---|
| `large-qrcode-transfer` | 大容量二维码文本传输工具（Electron + Vue 3）。将任意长度文本自动分片为多个二维码，扫码即可还原原文，支持自动播放、键盘快捷键、剪贴板读取、跨平台打包。 |
| `qrcode-transfer-web` | 同款工具的轻量单文件网页版。构建产物仅约 40KB 的单个 HTML，双击浏览器即用，功能与桌面版一致，适合内网快速分发。 |
| `qrcode-multi-scanner` | 上面两个工具的 Android 接收端（Kotlin + Compose + CameraX + ML Kit）。按顺序逐张扫描分片二维码，每张内容独立保存，最后拼回完整文本，可复制或导出 TXT。完全离线、无网络权限、无账号、无后端。 |
| `qrcode-multi-scanner-web` | **二维码数据接收端 · Web 离线版**。上面两个生成端的浏览器接收端（纯 HTML5 + ES Modules + Vite + zxing-wasm，无前端框架、无后端、扫码数据仅在本机处理）。支持单次扫码与连续扫码自动合成、重复分片过滤、JSON 协议帧乱序/缺失补扫/MD5 校验/gzip 解压、图片扫码备用入口、进度与缺失分片展示；摄像头按实际视频分辨率采集，扫描框区域映射到原始视频坐标并自动回退整帧，适配高密度二维码。全部资源（含 WASM、Worker、图标）本地内联打包，提供离线 PWA（`dist/`）与约 1.4 MB 单文件 HTML 两种交付方式，兼容当前生成端的纯文本分片协议与文档中的 JSON 帧协议。<br>[在线扫码工具](https://zhihengdu.github.io/learning-lab/qrcode-multi-scanner-web/) · [子项目文档](qrcode-multi-scanner-web/README.md) · [v1.0.0 下载](https://github.com/13837678992/learning-lab/releases/tag/qrcode-multi-scanner-web-v1.0.0) |

### 桌面应用 & 工具

| 子项目 | 说明 |
|---|---|
| `my-electron-app` | Electron 桌面应用入门学习。 |
| `rust_lib` | Rust 库项目，包含 WebAssembly 缩略图生成模块（wasm-bindgen + image）。 |
| `playwright_demo` | Playwright 端到端自动化测试练习。 |
| `api-debug-toolkit` | **API Debug Toolkit — API 接口联调工具集**。内网前后端联调台账：登记接口报错与接口缺失、后端代发请求做「测试运行」、接口请求一键解析（fetch/cURL）、人员与 IP 管理、内置 nginx 前端代理可视化管理、代码块收藏、记录留言与 WebSocket 实时同步。前端 React 19 + TypeScript + Vite + Ant Design，后端 Go 标准库 + SQLite（纯 Go 驱动），单 exe 绿色分发。上游项目为 [DevTool](https://gitee.com/su-zihan12138/devtool)，源码来源与版权信息见 [UPSTREAM.md](api-debug-toolkit/UPSTREAM.md)。<br>[子项目文档](api-debug-toolkit/README.md) · [v1.0.0 下载](https://github.com/13837678992/learning-lab/releases/tag/api-debug-toolkit-v1.0.0) |
| `instagram-downloader` | **Instagram Downloader**。轻量、免费、本地运行的 macOS 原生 Instagram 图片下载工具（Swift + SwiftUI，Apple Silicon / macOS 15+），使用 gallery-dl 作为下载引擎。支持单图、多图、批量链接与用户主页（确认范围与最大帖子数）下载，默认仅图片、保留原始画质；可选「统一目录保存」（`用户名_帖子ID_序号.扩展名`）与「剪贴板自动下载」（复制帖子链接即自动入队，严格校验域名、去重、系统通知）；串行队列、取消/重试、429 与登录失效暂停、下载历史、浏览器 Cookie 本地读取、日志脱敏、菜单栏控制。<br>[子项目文档](instagram-downloader/README.md) · [更新日志](instagram-downloader/CHANGELOG.md) · [最新版本 v1.1.0](https://github.com/13837678992/learning-lab/releases/tag/instagram-downloader-v1.1.0) · [历史版本 v1.0.0](https://github.com/13837678992/learning-lab/releases/tag/instagram-downloader-v1.0.0) |

### AI & 数据

| 子项目 | 说明 |
|---|---|
| `agents_study` | AI Agent 学习，Python 编写的工具调用示例（天气查询、景点搜索等）。 |
| `awesome-ai-learning` | AI 学习资源汇总。 |
| `python-study` | Python 基础练习。 |

### 其他

| 子项目 | 说明 |
|---|---|
| `deepjavascript` | 深入 JavaScript 的学习笔记。 |

## 使用说明
1. 克隆仓库：
   ```bash
   git clone https://github.com/13837678992/learning-lab.git 
   ```
2. 进入你感兴趣的子项目目录，例如：
   ```bash 
   cd learning-lab/front-vue-study 
   ```

3. 根据子项目的 README 或说明，安装依赖并运行。例如常见流程：
   ```bash
   npm install
   npm run dev
   ```

4. 若子项目为 Java 或 Python 类型，则按照各自说明（例如 `mvn clean install`、`python main.py`）进行。
5. 建议经常更新：
   ```bash
   git pull origin master
   ```

> 提示：每个子项目可能有不同的技术栈、目录结构及运行方式。请先查看该子项目目录下是否有 README 或说明文件。

## 贡献说明

欢迎你为该仓库提交 issues 或 pull requests：

+ 如果你发现某个子项目有错误、可以改进或需要完善，欢迎提交修复或增强。
+ 若你有新的学习项目或练习，也可按现有目录结构新增子目录并提交。
+ 提交 PR 前，请确保代码格式简洁、可读，并在 README 中附上使用说明。

## 许可证

本仓库采用 MIT License 开源协议。
你可以自由使用、修改、分发，只需保留原始许可声明即可。

感谢你关注并使用本项目！如果你有任何问题或建议，欢迎在 Issues 中提出。
