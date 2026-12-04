#!/usr/bin/env bash
# deploy.sh —— 一键把 devtool 部署到远端(100.87.143.128:8888)
#
# 使用方法:
#   1) 在 100.87.143.128 上克隆代码(或 git pull):
#        git clone git@gitee.com:su-zihan12138/devtool.git ~/devtool   # 首次
#        cd ~/devtool && git pull                                     # 后续
#   2) 跑这个脚本(在 100.87.143.128 上,在 devtool 仓库根目录):
#        bash deploy.sh
#
# 做了 3 件事:
#   1) make build  →  把 frontend 编译到 backend/web/dist/
#   2) 杀掉占 8888 端口的旧进程
#   3) 后台启动 backend/devtool 二进制
#      日志写到 ./devtool.log
#      PID 写到 ./devtool.pid
#
# 常用操作:
#   bash deploy.sh                  # 部署
#   tail -f devtool.log             # 看日志
#   kill $(cat devtool.pid)         # 停服
#   ./devtool --help                # 直接运行

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_ROOT"

PORT="${PORT:-8888}"
LOG_FILE="$REPO_ROOT/devtool.log"
PID_FILE="$REPO_ROOT/devtool.pid"
BIN="$REPO_ROOT/backend/devtool"

echo "=== [1/3] 构建前端 → backend/web/dist ==="
make build

echo ""
echo "=== [2/3] 杀掉占 ${PORT} 的旧进程 ==="
# lsof 在 macOS / Linux 大部分发行版都有
PIDS="$(lsof -ti tcp:"$PORT" 2>/dev/null || true)"
if [ -n "$PIDS" ]; then
  echo "    找到旧进程: $PIDS"
  echo "$PIDS" | xargs kill -9 2>/dev/null || true
  sleep 1
  REMAINING="$(lsof -ti tcp:"$PORT" 2>/dev/null || true)"
  if [ -n "$REMAINING" ]; then
    echo "    端口仍被占用: $REMAINING,放弃"
    exit 1
  fi
else
  echo "    端口空闲,无需杀进程"
fi

# 清理本脚本自身的 pid 文件(防止误杀新进程)
[ -f "$PID_FILE" ] && rm -f "$PID_FILE"

echo ""
echo "=== [3/3] 编译后端二进制 + 后台启动 ==="
(cd backend && go build -o devtool .)
echo "    启动: $BIN"
# 关键:cwd 必须是 backend/(后端默认 WebDir="web/dist" 是相对路径,
# 在项目根跑会找不到 backend/web/dist → 503 提示页)。
# 用 pushd/popd 改 cwd 再回滚,不要用子 shell —— 后台进程 PID 在父 shell 才能拿到。
pushd backend > /dev/null
nohup ./devtool > "$LOG_FILE" 2>&1 &
NEW_PID=$!
popd > /dev/null
echo "$NEW_PID" > "$PID_FILE"
echo "    PID: $NEW_PID (写入 $PID_FILE)"
echo "    日志: $LOG_FILE"

# 给进程 2 秒启动,看是不是还活着
sleep 2
if kill -0 "$NEW_PID" 2>/dev/null; then
  echo ""
  echo "✅ 部署完成,${PORT} 端口已就绪"
  echo "   健康检查: curl http://localhost:${PORT}/api/health"
else
  echo ""
  echo "❌ 进程已退出,看日志排错:"
  echo "   tail -50 $LOG_FILE"
  exit 1
fi
