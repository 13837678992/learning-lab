# DevTool 一键命令
# ─────────────────────────────────────────────
# 常用:
#   make install          首次安装前端依赖
#   make build            构建前端(产物输出到 backend/web/dist)
#   make run              启动后端(对外提供页面 + 接口)
#   make dev              构建前端 + 启动后端(改完代码跑这一条)
#   make test             跑前端测试(vitest)
#   make clean            清理前端构建产物
#   make build-windows    编译 Windows exe
#   make package-windows  打 devtool-windows-amd64.zip(含 exe + web/dist + nginx)
#
# 说明:前端不单独起开发服务器对外用;改完代码 `make dev` 重新构建并由后端提供。
# Windows 分发包流程:
#   make package-windows  →  出 dist/devtool-windows-amd64.zip
#   把 zip 发给 Windows 用户,解压后双击 devtool.exe 即可。
#   web/dist/ 需与 devtool.exe 同级;nginx-1.31.2/ 也需同级。
#   数据库会在 exe 旁边自动建 data/。

FRONTEND_DIR := frontend
BACKEND_DIR  := backend
DIST_DIR     := dist

.PHONY: install build run dev test clean help build-windows package-windows

help:
	@grep -E '^#   ' Makefile | sed 's/^#   //'

install:
	cd $(FRONTEND_DIR) && npm install

build:
	cd $(FRONTEND_DIR) && npm run build

run:
	cd $(BACKEND_DIR) && go run .

# 一条命令完成「打包前端 → 启动后端」的完整工作流
dev: build run

# 编译 Windows exe(不再嵌入前端,前端从 web/dist/ 目录读取)
build-windows: build
	cd $(BACKEND_DIR) && \
		GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
		go build -ldflags="-s -w" -o devtool.exe .

# 打 Windows 分发包:zip 里包含 devtool.exe + web/dist/ + nginx-1.31.2/
package-windows: build-windows
	mkdir -p $(DIST_DIR)
	rm -f $(DIST_DIR)/devtool-windows-amd64.zip
	zip -j $(DIST_DIR)/devtool-windows-amd64.zip $(BACKEND_DIR)/devtool.exe
	zip -r $(DIST_DIR)/devtool-windows-amd64.zip $(BACKEND_DIR)/web/dist
	zip -r $(DIST_DIR)/devtool-windows-amd64.zip nginx-1.31.2 \
		-x "nginx-1.31.2/logs/*" \
		-x "nginx-1.31.2/temp/*"
	@echo ""
	@echo "✅ 分发包: $(DIST_DIR)/devtool-windows-amd64.zip"
	@echo "   内容: devtool.exe + web/dist/(前端静态文件) + nginx-1.31.2/"
	@echo "   数据库: 首次运行会在 exe 旁边自动建 data/"

clean:
	rm -rf $(BACKEND_DIR)/web/dist/*
	touch $(BACKEND_DIR)/web/dist/.gitkeep
	rm -f $(BACKEND_DIR)/devtool $(BACKEND_DIR)/devtool.exe

test: ## 跑前端测试(vitest)
	cd $(FRONTEND_DIR) && npx vitest run
