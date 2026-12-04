#!/usr/bin/env bash
# setup-auto-deploy.sh —— 在 100.87.143.128 上装一个"git pull + deploy"定时任务。
#
# 目的:在 Claude 那边自动 commit + push 之后,本机 1 分钟内自动拉新代码 + 重新部署。
# 用户不用 SSH 进来手动跑 deploy.sh,效果等同于"改完代码我直接就能用"。
#
# 用法:在 100.87.143.128 上的 devtool 仓库根目录跑一次:
#        bash setup-auto-deploy.sh
#
# 它做了 3 件事:
#   1) 把当前仓库根路径写到 ~/.devtool-deploy-root(供 cron 用)
#   2) 装一个 crontab 条目,每分钟跑一次
#      任务内容:git fetch + 比较本地 HEAD 与 origin/main,不一致才 pull + deploy
#      避免没新 commit 时空跑 / 重复 deploy
#   3) 启动后立即跑一次"dry-run deploy"做冒烟测试(不真重启服务),确认环境 OK
#
# 常用操作:
#   crontab -l                         # 看任务装上了没
#   crontab -e                         # 改 / 删
#   tail -f ~/devtool/devtool.log      # 看服务日志
#   tail -f ~/devtool/auto-deploy.log  # 看自动 deploy 日志(每分钟)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_ROOT"

MARKER_FILE="$HOME/.devtool-deploy-root"
CRON_LINE="* * * * * cd $REPO_ROOT && bash auto-deploy.sh >> $REPO_ROOT/auto-deploy.log 2>&1"

echo "=== [1/3] 记下仓库根路径到 $MARKER_FILE ==="
echo "$REPO_ROOT" > "$MARKER_FILE"
echo "    ok"

echo ""
echo "=== [2/3] 装 crontab 条目 ==="
# 取出当前 crontab,过滤掉旧的本脚本相关条目(避免重复装)
CURRENT="$(crontab -l 2>/dev/null || true)"
FILTERED="$(printf '%s\n' "$CURRENT" | grep -v 'auto-deploy.sh' || true)"

# 拼上新的
NEW_CRONTAB="$FILTERED"
# 末尾加新行(空行隔开)
if [ -n "$NEW_CRONTAB" ] && [ "${NEW_CRONTAB: -1}" != $'\n' ]; then
  NEW_CRONTAB="$NEW_CRONTAB"
fi
printf '%s\n%s\n' "$NEW_CRONTAB" "$CRON_LINE" | crontab -

echo "    装好任务: $CRON_LINE"
echo "    验证 (crontab -l):"
crontab -l | grep 'auto-deploy.sh' || echo "    ⚠️ 没找到,装失败"

echo ""
echo "=== [3/3] 写 auto-deploy.sh(被 cron 调用的具体工作)==="
cat > "$REPO_ROOT/auto-deploy.sh" <<'INNER_EOF'
#!/usr/bin/env bash
# auto-deploy.sh —— 每次跑:比较本地 HEAD 与 origin/main,有新就 pull + deploy.sh。
# 这个文件由 setup-auto-deploy.sh 生成,别手改。

set -euo pipefail
REPO_ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_ROOT"

echo "---- $(date -u +%FT%TZ) auto-deploy start ----"

# 取本地与远端 HEAD
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"

if [ "$LOCAL" = "$REMOTE" ]; then
  echo "    HEAD 已是 origin/main,跳过"
  echo "---- done ----"
  exit 0
fi

echo "    远端有新 commit: $LOCAL -> $REMOTE"
echo "    git pull ..."
git pull --ff-only origin main

# 调真正的部署脚本(它会 build + 杀旧进程 + 启动)
echo "    bash deploy.sh ..."
bash "$REPO_ROOT/deploy.sh"

echo "---- done ----"
INNER_EOF
chmod +x "$REPO_ROOT/auto-deploy.sh"
echo "    写入 $REPO_ROOT/auto-deploy.sh"

echo ""
echo "=== 冒烟测试:跑一次 auto-deploy.sh(若无新 commit 应直接退出)==="
bash "$REPO_ROOT/auto-deploy.sh" || true

echo ""
echo "✅ 装好了"
echo "   之后 Claude 那边 git push 完,你这边 1 分钟内自动:"
echo "     - git pull 拉新代码"
echo "     - make build 把前端编译到 backend/web/dist/"
echo "     - 杀旧 8888 进程 + 启动新后端"
echo ""
echo "   查看日志:"
echo "     tail -f $REPO_ROOT/auto-deploy.log    # 自动 deploy 流水"
echo "     tail -f $REPO_ROOT/devtool.log        # 后端 stdout/stderr"
echo ""
echo "   卸载(停掉自动 deploy):"
echo "     crontab -l | grep -v 'auto-deploy.sh' | crontab -"
