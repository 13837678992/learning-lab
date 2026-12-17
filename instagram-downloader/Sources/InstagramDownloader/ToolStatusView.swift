import SwiftUI
import AppKit
import InstagramDownloaderCore

struct ToolStatusView: View {
    @ObservedObject var model: AppModel
    @ObservedObject var tools: ToolManager
    @ObservedObject var dependencies: DependencyChecker
    @Environment(\.dismiss) private var dismiss

    init(model: AppModel) {
        self.model = model
        self.tools = model.tools
        self.dependencies = model.dependencies
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("依赖与更新")
                        .font(.system(size: 17, weight: .semibold))
                    Text("使用 Homebrew 管理 gallery-dl；不会修改 Node、Volta 或 Python 全局环境。")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if tools.isBusy {
                    ProgressView().controlSize(.small)
                }
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 16))
                        .foregroundStyle(.tertiary)
                }
                .buttonStyle(.borderless)
                .keyboardShortcut(.cancelAction)
            }

            VStack(alignment: .leading, spacing: 8) {
                toolRow(
                    name: "gallery-dl",
                    icon: "arrow.down.circle",
                    version: dependencies.snapshot.galleryDLVersion,
                    path: dependencies.snapshot.galleryDL,
                    required: true
                )
                Divider().opacity(0.5)
                toolRow(
                    name: "Homebrew",
                    icon: "shippingbox",
                    version: dependencies.snapshot.brewVersion,
                    path: dependencies.snapshot.brew,
                    required: false
                )
                Divider().opacity(0.5)
                toolRow(
                    name: "yt-dlp（可选，视频下载）",
                    icon: "film",
                    version: dependencies.snapshot.ytDlpVersion,
                    path: dependencies.snapshot.ytDlp,
                    required: false
                )
            }
            .padding(12)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Color.primary.opacity(0.035))
            )

            if !dependencies.snapshot.hasGalleryDL {
                Label(
                    dependencies.snapshot.hasBrew
                        ? "缺少 gallery-dl，可点“安装 gallery-dl”通过 Homebrew 安装。"
                        : "未检测到 Homebrew。请先访问 brew.sh 安装 Homebrew，再安装 gallery-dl。应用不会静默执行安装脚本。",
                    systemImage: "exclamationmark.triangle.fill"
                )
                .font(.system(size: 11))
                .foregroundStyle(.orange)
                .fixedSize(horizontal: false, vertical: true)
            }

            if let lastMessage = tools.resultMessage {
                Text(lastMessage)
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(Color.primary.opacity(0.04))
                    )
            }

            HStack(spacing: 8) {
                if !dependencies.snapshot.hasGalleryDL, dependencies.snapshot.hasBrew {
                    Button("安装 gallery-dl") { model.installGalleryDL() }
                        .buttonStyle(.borderedProminent)
                        .disabled(tools.isBusy)
                }
                Button("检查 gallery-dl 更新") { model.checkToolUpdates() }
                    .buttonStyle(.bordered)
                    .disabled(tools.isBusy || !dependencies.snapshot.hasGalleryDL)
                Button("更新 gallery-dl") { model.updateGalleryDL() }
                    .buttonStyle(.bordered)
                    .disabled(tools.isBusy || !dependencies.snapshot.hasBrew)
                Button {
                    Task { await model.refreshDependencies() }
                } label: {
                    Label("重新检测", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.bordered)
                .disabled(tools.isBusy || dependencies.isChecking)
                Spacer()
                if tools.isBusy {
                    Button("取消操作") { model.cancelToolOperation() }
                        .buttonStyle(.bordered)
                        .tint(.red)
                }
            }

            if !dependencies.snapshot.hasBrew {
                HStack(spacing: 8) {
                    Image(systemName: "safari")
                        .foregroundStyle(.secondary)
                    Text("Homebrew 安装说明：打开 brew.sh 按官方步骤安装。")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("打开 brew.sh") {
                        if let url = URL(string: "https://brew.sh") {
                            NSWorkspace.shared.open(url)
                        }
                    }
                    .buttonStyle(.link)
                }
            }

            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("操作日志")
                        .font(.system(size: 11, weight: .semibold))
                    Spacer()
                    Button("复制日志") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(tools.logLines.joined(separator: "\n"), forType: .string)
                    }
                    .buttonStyle(.link)
                    .font(.system(size: 10.5))
                    .disabled(tools.logLines.isEmpty)
                }

                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 2) {
                            if tools.logLines.isEmpty {
                                Text("暂无日志。")
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundStyle(.tertiary)
                            } else {
                                ForEach(Array(tools.logLines.enumerated()), id: \.offset) { index, line in
                                    Text(line)
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .textSelection(.enabled)
                                        .id(index)
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                    }
                    .frame(height: 170)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(Color(nsColor: .textBackgroundColor).opacity(0.8))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
                    )
                    .onChange(of: tools.logLines.count) { _, count in
                        guard count > 0 else { return }
                        withAnimation(.easeOut(duration: 0.15)) {
                            proxy.scrollTo(count - 1, anchor: .bottom)
                        }
                    }
                }
            }

            HStack {
                Text("版本 \(model.appVersion) · 日志已脱敏，不包含 Cookie / Token / 带认证参数的链接。")
                    .font(.system(size: 10))
                    .foregroundStyle(.tertiary)
                Spacer()
                Button("打开日志目录") { model.openLogsDirectory() }
                    .buttonStyle(.link)
                    .font(.system(size: 10.5))
            }
        }
        .padding(20)
        .frame(width: 620)
        .interactiveDismissDisabled(tools.isBusy)
        .onAppear {
            if !tools.isBusy {
                Task { await model.refreshDependencies() }
            }
        }
    }

    private func toolRow(name: String, icon: String, version: String?, path: String?, required: Bool) -> some View {
        HStack(spacing: 9) {
            Image(systemName: icon)
                .font(.system(size: 12))
                .foregroundStyle(version == nil ? Color.secondary : Color.accentColor)
                .frame(width: 18)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    Text(name)
                        .font(.system(size: 11.5, weight: .medium))
                    if let version {
                        Text(version)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                }
                if let path {
                    Text(path)
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .textSelection(.enabled)
                }
            }
            Spacer()
            if version == nil {
                StatusBadge(
                    text: required ? "未安装" : "未检测到",
                    tint: required ? .orange : .secondary
                )
            } else {
                StatusBadge(text: "可用", tint: .green)
            }
        }
    }
}
