import SwiftUI
import AppKit
import InstagramDownloaderCore

struct AboutView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        AboutContent(model: model)
    }
}

private struct AboutContent: View {
    @ObservedObject var model: AppModel
    @ObservedObject var dependencies: DependencyChecker
    @Environment(\.openWindow) private var openWindow

    init(model: AppModel) {
        self.model = model
        self.dependencies = model.dependencies
    }

    private let features: [(String, String)] = [
        ("photo.on.rectangle", "单图 / 多图 / 批量链接 / 主页确认下载"),
        ("folder", "统一目录保存或按 用户名/帖子ID 分类"),
        ("clipboard", "剪贴板自动下载（可选，默认关闭）"),
        ("list.bullet.rectangle", "串行队列、取消、重试与下载历史"),
        ("lock.shield", "浏览器 Cookie 本地读取，日志脱敏")
    ]

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color(red: 0.55, green: 0.22, blue: 0.92),
                                     Color(red: 0.91, green: 0.27, blue: 0.54),
                                     Color(red: 0.98, green: 0.55, blue: 0.26)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .frame(width: 72, height: 72)
                    .shadow(color: Color.purple.opacity(0.28), radius: 12, y: 5)
                Image(systemName: "camera.fill")
                    .font(.system(size: 32, weight: .semibold))
                    .foregroundStyle(.white)
            }

            VStack(spacing: 2) {
                Text("Instagram Downloader")
                    .font(.system(size: 20, weight: .bold, design: .rounded))
                Text(model.versionSummary)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
            }

            Text("轻量、免费、本地运行的 macOS Instagram 图片下载工具。使用 gallery-dl 作为下载引擎，默认仅下载图片，不二次压缩、不加水印、不修改图片格式。")
                .font(.system(size: 11.5))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 16)

            VStack(alignment: .leading, spacing: 6) {
                ForEach(features, id: \.1) { feature in
                    HStack(spacing: 8) {
                        Image(systemName: feature.0)
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Color.accentColor)
                            .frame(width: 16)
                        Text(feature.1)
                            .font(.system(size: 11))
                            .foregroundStyle(.primary)
                        Spacer(minLength: 0)
                    }
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Color.primary.opacity(0.035))
            )

            VStack(alignment: .leading, spacing: 6) {
                statusRow("gallery-dl", value: dependencies.snapshot.galleryDLVersion ?? "未安装")
                statusRow("Homebrew", value: dependencies.snapshot.brewVersion ?? "未检测到")
                statusRow("yt-dlp（可选）", value: dependencies.snapshot.ytDlpVersion ?? "未检测到")
            }
            .padding(12)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Color.primary.opacity(0.035))
            )

            HStack(spacing: 14) {
                linkButton("使用说明", url: AppPaths.readmeURL)
                linkButton("更新日志", url: AppPaths.changelogURL)
                linkButton("版本发布", url: AppPaths.releasesURL)
                linkButton("源码", url: AppPaths.projectURL)
            }
            .font(.system(size: 11))

            Text("Cookie / Token / Session 不会上传、打印或写入日志；认证信息仅由 gallery-dl 在本地读取。本项目与 Instagram、Meta 无隶属关系。")
                .font(.system(size: 10))
                .foregroundStyle(.tertiary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 10)

            HStack(spacing: 8) {
                Button("依赖与更新") {
                    openWindow(id: "main")
                    NSApplication.shared.activate(ignoringOtherApps: true)
                    model.showToolSheet = true
                }
                Button("打开下载目录") { model.openSaveDirectory() }
                Button("复制版本信息") { model.copyDiagnosticSummary() }
                Button("gallery-dl 项目") { model.openProjectHomepage() }
            }

            Spacer(minLength: 0)
        }
        .padding(20)
        .frame(width: 480, height: 600)
        .onAppear {
            Task { await model.refreshDependencies() }
        }
    }

    private func statusRow(_ name: String, value: String) -> some View {
        HStack {
            Text(name)
                .font(.system(size: 11, weight: .medium))
            Spacer()
            Text(value)
                .font(.system(size: 10.5, design: .monospaced))
                .foregroundStyle(.secondary)
        }
    }

    private func linkButton(_ title: String, url: URL) -> some View {
        Button(title) {
            NSWorkspace.shared.open(url)
        }
        .buttonStyle(.link)
    }
}
