# 上游来源与版权说明

本文件记录 api-debug-toolkit 的上游来源、版权状态、迁入过程与本次修改范围，
用于保证原作者与原始仓库信息不被丢失。

---

## 一、上游项目信息

| 项目 | 内容 |
|---|---|
| 原项目名称 | DevTool（开发环境工具） |
| 原作者 | `jxgm` <w17681264762@163.com> |
| 原始仓库地址 | https://gitee.com/su-zihan12138/devtool |
| 上游默认分支 | `main`（`origin/HEAD -> origin/main`） |
| 上游 commit SHA | **无法确认**（见下文「三、源码对应关系」） |
| 软件名称（未变更） | 可执行文件仍为 `devtool.exe`，Windows 分发包仍为 `devtool-windows-amd64.zip`；`README` 与页面标题仍沿用原项目名 |
| 项目迁入日期 | 2026-12-04 |

## 二、授权与许可证状态

- 上游仓库中**没有 LICENSE 文件**，`README.md` 中也**没有声明任何开源许可证**。
- 因此本项目**不添加** MIT、Apache-2.0 或其他许可证，`learning-lab` 根目录 README 中的
  MIT 声明**不自动适用于**本子项目。
- 版权归原作者（`jxgm` / Gitee `su-zihan12138`）所有。
- **版权 / 再分发状态：未明确。** 公开托管与分发本项目的二进制产物，需以原作者确认为准。
  在未获得明确授权前，本仓库仅视为作者个人的整理存档，不构成任何形式的再分发许可。
- 内置的 `nginx-1.31.2/` 为第三方组件，遵循其自带许可
  （`nginx-1.31.2/docs/LICENSE`、`OpenSSL.LICENSE`、`PCRE.LICENCE`、`zlib.LICENSE`）。

## 三、源码对应关系

迁入时的实际情况（已核实）：

1. 本地 `api-debug-toolkit/` 目录中已包含完整源码（backend / frontend / Makefile / docs /
   nginx / deploy 脚本），**没有**独立 `.git` 目录，**不需要**从上游重新 clone 迁入。
2. 迁入时对上游 `main` 分支做过一次浅克隆（`--depth 1`）用于核对来源，当时 HEAD 为：

   ```
   fbfd8243e249bc935e89c9cc18146cc84f877ff3
   2026-12-04 16:06:16 +0800
   feat: Windows 托盘常驻、人员工号与排序、前端性能降级
   ```

3. 对比结论：本地源码与上述 HEAD **不完全一致**（backend 的 `tray_*.go`、
   `nginxmgr/command_*.go`、前端 `lib/people.ts` 等文件在上游存在而本地没有；
   另有多处文件内容不同）。本地源码目录中文件时间戳集中在 2026-07-05，
   早于上游最新提交时间，**无法确认**本地源码对应的确切上游 commit。

因此 `UPSTREAM.md` 中的 commit SHA 标记为**无法确认**，不做猜测。
`docs/upstream-README.md` 是迁入时本地 README 的原样副本，可作为对照基线。

## 四、当前项目与上游的关系

- api-debug-toolkit 是 [learning-lab](../README.md) 仓库下的一个**普通子项目目录**，
  由 learning-lab 的 Git 仓库统一追踪，不是 submodule。
- 源码沿用上游版本；本次迁入**未修改任何业务代码**，也未做重构或依赖升级。
- 后续若需同步上游更新，应由维护者手动比对上游仓库后进行，本项目不设置自动同步。

## 五、本次实际修改范围

仅以下内容属于本次迁入的改动：

| 文件 | 改动 |
|---|---|
| `README.md` | 重写为中文项目文档（原 README 备份为 `docs/upstream-README.md`） |
| `CHANGELOG.md` | 新增 |
| `UPSTREAM.md` | 新增（本文件） |
| `docs/upstream-README.md` | 新增，上游 README 原样保留 |
| `SHA256SUMS.txt` | 新增，发布用校验文件（不随 Git 追踪，仅作 Release 附件） |
| `learning-lab/README.md` | 新增 api-debug-toolkit 项目条目与下载入口 |

未改动：所有 `backend/`、`frontend/`、`nginx-1.31.2/` 下的源码与资源，
`Makefile`、`deploy.sh`、`setup-auto-deploy.sh`、`docs/build-windows.md`、`.gitignore`。

## 六、发布说明

- Release 附件由**用户提前构建**的 `dist/devtool-windows-amd64.zip` 派生的去敏版本上传
  （删除 `data/` 与全部日志、替换 `devtool-nginx.conf` 为 `127.0.0.1` 安全默认值），
  本次**未重新构建、未重新打包、未运行程序、未做功能测试**。
- 因此无法保证附件二进制与仓库中当前源码逐行对应；如需要，请按 `README.md`
  「本地开发说明」自行构建。
