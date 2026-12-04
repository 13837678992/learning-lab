# CHANGELOG

本项目（API Debug Toolkit — API 接口联调工具集）的记录分为两部分：

- **上游功能历史**：源码来自 Gitee 上游仓库，功能开发历史以[上游仓库](https://gitee.com/su-zihan12138/devtool)为准，本文件不重复罗列，也不把原有功能描述为本次新增。
- **learning-lab 内的变更**：自迁入 learning-lab 起开始记录。

版本号说明：`v1.0.0` 是 **api-debug-toolkit 在 learning-lab 内的首次发行版本**，
不代表上游项目的原始版本号。上游 `frontend/package.json` 中的 `version` 为 `0.1.0`，
仅用于前端包标识，未作为本项目的发行版本。

---

## [v1.0.0] — 2026-12-04

首次发行：项目迁入 learning-lab，完成文档整理，并将已有打包产物发布为 Release。

### 项目迁入

- 源码迁入 learning-lab，作为普通子项目管理，目录固定为 `api-debug-toolkit/`。
- 不携带上游 `.git` 目录，不使用 Git Submodule，不创建 `.gitmodules`；由 learning-lab 仓库统一追踪。
- 保留上游全部源码、配置文件、构建脚本（`Makefile` / `deploy.sh` / `setup-auto-deploy.sh`）、依赖锁文件（`frontend/package-lock.json`、`backend/go.sum`）与内置 `nginx-1.31.2/`。
- **未修改任何业务代码**。

### 文档

- 新增 / 完善 `README.md`：项目介绍、快速下载、快速使用、功能介绍、技术栈、目录结构、本地开发说明、构建产物说明、上游来源与版权说明。
- 新增 `CHANGELOG.md`（本文件）。
- 新增 `UPSTREAM.md`：记录上游来源、作者、commit、迁入日期、授权状态与本次修改范围。
- 新增 `docs/upstream-README.md`：上游原始 README 原样保留，便于对照。
- learning-lab 根 `README.md` 增加 api-debug-toolkit 项目条目与下载入口。

### 打包产物与发布

- 直接使用用户提前构建好的 `dist/devtool-windows-amd64.zip`，**本次未重新构建、未重新打包**。
- 构建日期与源码版本的对应关系没有构建记录可证明，源码可能比产物更新。
- 原始 zip 内含 `data/devtool.db`（真实联调登记数据，含内网 IP 与 Authorization Token）、
  `devtool.log`、nginx 访问日志，以及带真实内网代理地址的 `nginx-1.31.2/conf/devtool-nginx.conf`，
  不适合公开分发。因此 Release 附件为**去敏版本**，仅做两类改动：
  1. 删除 `data/` 与全部日志（`devtool.log`、`nginx-1.31.2/logs/*`）；
  2. 将 `devtool-nginx.conf` 替换为全部指向 `127.0.0.1` 的安全默认配置
     （该文件本身是程序自动生成的运行时文件，保存一次代理配置即会重新生成）。
  `devtool.exe` / `web/dist/` / nginx 其余文件原样保留。原始 zip 未做任何修改，仍保留在本地 `dist/`。
- 去敏后附件：`devtool-windows-amd64.zip`，11,173,804 字节，
  SHA256 `77f660cff92b516a6b79bbf5908f421b8f99bd2dc2d2fe93c9d05e0bf6fe6723`。
- 生成 `SHA256SUMS.txt` 随 Release 一并提供，用于下载后完整性校验。
- 未执行任何业务功能测试、依赖安装、前端/后端构建或程序启动。

### 已知事项 / 待确认

- 上游仓库**未提供 LICENSE**，本项目未添加任何开源许可证，版权归原作者所有；
  公开再分发的授权情况需与原作者确认，详见 `UPSTREAM.md`。
- 本地源码与上游 `main` 分支当前 HEAD（`fbfd824`）存在差异，无法确认本地源码对应的确切上游 commit。
- 仅提供 Windows amd64 产物，暂无 macOS / Linux / Windows arm64 构建。

---

## Release 下载

| 版本 | Tag | Release |
|---|---|---|
| v1.0.0 | `api-debug-toolkit-v1.0.0` | https://github.com/13837678992/learning-lab/releases/tag/api-debug-toolkit-v1.0.0 |
