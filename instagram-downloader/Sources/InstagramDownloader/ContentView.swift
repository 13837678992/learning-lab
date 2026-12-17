import SwiftUI
import AppKit
import InstagramDownloaderCore

struct ContentView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        HSplitView {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HeaderView(manager: model.manager)
                    DependencyBanner(model: model, dependencies: model.dependencies, tools: model.tools)
                    InputCardView(model: model)
                    QueueSectionView(manager: model.manager, model: model)
                    FooterView(model: model)
                }
                .padding(22)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minWidth: 660, idealWidth: 820)

            HistorySidebarView(history: model.history, model: model)
                .frame(minWidth: 270, idealWidth: 310, maxWidth: 380)
        }
        .background(Color(nsColor: .windowBackgroundColor))
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button {
                    model.showToolSheet = true
                } label: {
                    Label("依赖与更新", systemImage: "wrench.and.screwdriver")
                }
                .help("检查并更新 gallery-dl")

                Button {
                    model.openSaveDirectory()
                } label: {
                    Label("打开下载目录", systemImage: "folder")
                }
                .help("在 Finder 中打开保存目录")

                SettingsLink {
                    Label("设置", systemImage: "gearshape")
                }
                .help("设置")
            }
        }
        .sheet(item: $model.pendingProfile) { pending in
            ProfileConfirmView(pending: pending, model: model)
        }
        .sheet(isPresented: $model.showToolSheet) {
            ToolStatusView(model: model)
        }
        .alert(
            "提示",
            isPresented: Binding(
                get: { model.alertMessage != nil },
                set: { if !$0 { model.alertMessage = nil } }
            )
        ) {
            Button("好", role: .cancel) { model.alertMessage = nil }
        } message: {
            Text(model.alertMessage ?? "")
        }
        .overlay(alignment: .bottom) {
            if let toast = model.toast {
                Text(toast)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Color.black.opacity(0.78), in: Capsule())
                    .padding(.bottom, 22)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.toast)
    }
}

private struct HeaderView: View {
    @ObservedObject var manager: DownloadManager

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color(red: 0.55, green: 0.22, blue: 0.92),
                                     Color(red: 0.91, green: 0.27, blue: 0.54),
                                     Color(red: 0.98, green: 0.55, blue: 0.26)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .frame(width: 50, height: 50)
                    .shadow(color: Color.purple.opacity(0.25), radius: 10, y: 4)
                Image(systemName: "camera.fill")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(.white)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text("Instagram Downloader")
                    .font(.system(size: 24, weight: .bold, design: .rounded))
                Text("本地运行 · 基于 gallery-dl · 默认仅下载图片")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
            }

            Spacer()

            SummaryPills(manager: manager)
        }
    }
}

private struct SummaryPills: View {
    @ObservedObject var manager: DownloadManager

    var body: some View {
        let summary = manager.summary
        HStack(spacing: 6) {
            if summary.running > 0 || summary.queued > 0 {
                StatusBadge(
                    text: summary.running > 0 ? "下载中" : "队列 \(summary.queued)",
                    tint: .accentColor,
                    icon: "arrow.down.circle"
                )
            }
            if summary.completed > 0 {
                StatusBadge(text: "完成 \(summary.completed)", tint: .green, icon: "checkmark")
            }
            if summary.failed + summary.paused > 0 {
                StatusBadge(text: "失败 \(summary.failed + summary.paused)", tint: .red, icon: "exclamationmark")
            }
            if summary.images > 0 {
                CountChip(icon: "photo", text: "\(summary.images)")
            }
        }
    }
}

private struct FooterView: View {
    @ObservedObject var model: AppModel
    @ObservedObject var dependencies: DependencyChecker

    init(model: AppModel) {
        self.model = model
        self.dependencies = model.dependencies
    }

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "lock.shield")
                .font(.system(size: 10))
            Text("仅下载你有权访问的内容；Cookie / Token 不会写入日志。")
                .font(.system(size: 10.5))
            Spacer()
            Text("gallery-dl \(model.galleryDLVersionText)")
                .font(.system(size: 10.5, design: .monospaced))
            Button("依赖与更新") { model.showToolSheet = true }
                .buttonStyle(.link)
                .font(.system(size: 10.5))
        }
        .foregroundStyle(.tertiary)
        .padding(.top, 2)
    }
}
