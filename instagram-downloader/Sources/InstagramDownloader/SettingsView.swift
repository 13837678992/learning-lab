import SwiftUI
import AppKit
import InstagramDownloaderCore

struct SettingsView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        SettingsForm(model: model)
    }
}

private struct SettingsForm: View {
    @ObservedObject var model: AppModel
    @ObservedObject var dependencies: DependencyChecker
    @Environment(\.openWindow) private var openWindow

    @State private var showResetConfirmation = false

    init(model: AppModel) {
        self.model = model
        self.dependencies = model.dependencies
    }

    var body: some View {
        Form {
            Section {
                LabeledContent("保存目录") {
                    HStack(spacing: 8) {
                        Text(AppPaths.displayPath(model.settings.saveDirectory))
                            .font(.system(size: 11, design: .monospaced))
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .help(model.settings.saveDirectory)
                        Button("更改…") { model.chooseSaveDirectory() }
                        Button("打开") { model.openSaveDirectory() }
                    }
                }

                Toggle("下载完成后自动打开文件夹", isOn: $model.settings.autoOpenAfterDownload)
                Toggle("同时下载视频（默认仅图片）", isOn: $model.settings.downloadVideos)

                Toggle(isOn: $model.settings.unifiedDirectory) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("统一目录保存")
                        Text("关闭：按用户名/帖子 ID 分类；开启：所有文件直接保存到下载根目录，命名为 用户名_帖子ID_序号.扩展名")
                            .font(.system(size: 10.5))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                Toggle(isOn: $model.settings.clipboardAutoDownload) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("监听剪贴板并自动下载")
                        Text("开启后，复制 Instagram 帖子链接会自动加入队列并开始下载（仅帖子链接，不含用户主页）")
                            .font(.system(size: 10.5))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                LabeledContent("自动重试次数") {
                    Stepper(value: $model.settings.autoRetryCount, in: 0...3) {
                        Text("\(model.settings.autoRetryCount) 次")
                            .font(.system(size: 12, design: .monospaced))
                    }
                }

                LabeledContent("主页默认最大帖子数") {
                    Stepper(value: $model.settings.profileMaxPosts, in: 1...500) {
                        Text("\(model.settings.profileMaxPosts) 条")
                            .font(.system(size: 12, design: .monospaced))
                    }
                }

                Text(model.settings.unifiedDirectory
                     ? "当前为统一目录：Instagram/用户名_帖子ID_序号.扩展名。已存在文件默认跳过，不覆盖用户文件。"
                     : "当前为分类目录：Instagram/用户名/帖子ID/01.jpg。已存在文件默认跳过，不覆盖用户文件。")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.secondary)
            } header: {
                Text("下载")
            }

            Section {
                LabeledContent("登录来源") {
                    Picker("", selection: $model.settings.browser) {
                        ForEach(BrowserKind.allCases) { browser in
                            Text(browser.displayName).tag(browser)
                        }
                    }
                    .labelsHidden()
                    .frame(width: 140)
                }

                if model.settings.browser.supportsProfiles {
                    LabeledContent("浏览器配置文件") {
                        Picker("", selection: $model.settings.browserProfile) {
                            Text("默认配置文件").tag(String?.none)
                            ForEach(model.browserProfiles) { profile in
                                Text(profile.displayName).tag(String?.some(profile.id))
                            }
                        }
                        .labelsHidden()
                        .frame(width: 200)
                    }
                }

                HStack {
                    Button("在浏览器中打开 Instagram 登录") {
                        model.openLoginPage()
                    }
                    Spacer()
                    Text("读取范围仅限 instagram.com 域名")
                        .font(.system(size: 10.5))
                        .foregroundStyle(.secondary)
                }

                Text("应用不会要求输入 Instagram 密码，也不会上传、打印或记录 Cookie / Token / Session。Chrome、Edge 读取 Cookie 时可能弹出钥匙串授权；Safari 可能需要在“系统设置 → 隐私与安全性 → 完全磁盘访问权限”中授权。请自行授权，应用不会关闭系统安全机制。")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } header: {
                Text("登录与 Cookie")
            }

            Section {
                LabeledContent("gallery-dl") {
                    HStack(spacing: 8) {
                        Text(dependencies.snapshot.galleryDLVersion ?? "未安装")
                            .font(.system(size: 11, design: .monospaced))
                        StatusBadge(
                            text: dependencies.snapshot.hasGalleryDL ? "可用" : "缺失",
                            tint: dependencies.snapshot.hasGalleryDL ? .green : .orange
                        )
                    }
                }

                if let path = dependencies.snapshot.galleryDL {
                    Text(path)
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundStyle(.tertiary)
                        .textSelection(.enabled)
                }

                LabeledContent("自定义 gallery-dl 路径") {
                    HStack(spacing: 8) {
                        TextField("留空自动检测", text: Binding(
                            get: { model.settings.customGalleryDLPath ?? "" },
                            set: { model.settings.customGalleryDLPath = $0.isEmpty ? nil : $0 }
                        ))
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 10.5, design: .monospaced))
                        Button("选择…") { model.chooseGalleryDLExecutable() }
                    }
                }

                HStack {
                    Button("检查 gallery-dl 更新") { openToolSheet { model.checkToolUpdates() } }
                        .disabled(!dependencies.snapshot.hasGalleryDL)
                    Button("更新 gallery-dl") { openToolSheet { model.updateGalleryDL() } }
                        .disabled(!dependencies.snapshot.hasBrew)
                    if !dependencies.snapshot.hasGalleryDL {
                        Button("安装 gallery-dl") { openToolSheet { model.installGalleryDL() } }
                    }
                    Spacer()
                    Button("依赖与更新面板…") { openToolSheet() }
                }

                HStack(spacing: 14) {
                    Text("Homebrew：\(dependencies.snapshot.brewVersion ?? "未检测到")")
                    Text("yt-dlp：\(dependencies.snapshot.ytDlpVersion ?? "未检测到")")
                }
                .font(.system(size: 10.5))
                .foregroundStyle(.secondary)

                Text("兼容 Apple Silicon 的 /opt/homebrew/bin；启动时会自动检测依赖。已有依赖不会重复安装。")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.secondary)
            } header: {
                Text("依赖")
            }

            Section {
                HStack {
                    Button("打开下载目录") { model.openSaveDirectory() }
                    Button("打开日志目录") { model.openLogsDirectory() }
                    Button("gallery-dl 项目主页") { model.openProjectHomepage() }
                }

                Text("日志仅保存在本机，写入前已隐藏 URL、Cookie、Token 等敏感信息。下载失败的中文原因会显示在队列和历史记录中。")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } header: {
                Text("隐私与日志")
            }

            Section {
                HStack {
                    Text("版本 \(model.appVersion)")
                        .font(.system(size: 10.5))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("恢复默认设置") {
                        showResetConfirmation = true
                    }
                }
            }
        }
        .formStyle(.grouped)
        .confirmationDialog(
            "恢复默认设置？",
            isPresented: $showResetConfirmation,
            titleVisibility: .visible
        ) {
            Button("恢复默认", role: .destructive) {
                let saveDirectory = model.settings.saveDirectory
                model.settings = AppSettings(saveDirectory: saveDirectory)
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("会重置浏览器、视频、重试次数和路径设置，但保留当前保存目录与下载历史。")
        }
        .onAppear {
            if dependencies.snapshot.galleryDL == nil && dependencies.snapshot.brew == nil {
                Task { await model.refreshDependencies() }
            }
        }
    }

    private func openToolSheet(then action: (() -> Void)? = nil) {
        openWindow(id: "main")
        NSApplication.shared.activate(ignoringOtherApps: true)
        if let action {
            action()
        } else {
            model.showToolSheet = true
        }
    }
}
