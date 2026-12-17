import SwiftUI
import InstagramDownloaderCore

struct DependencyBanner: View {
    @ObservedObject var model: AppModel
    @ObservedObject var dependencies: DependencyChecker
    @ObservedObject var tools: ToolManager

    var body: some View {
        if !dependencies.snapshot.hasGalleryDL {
            missingBanner
        }
    }

    private var missingBanner: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .foregroundStyle(.orange)
                    .font(.system(size: 17))

                VStack(alignment: .leading, spacing: 4) {
                    Text("缺少 gallery-dl")
                        .font(.system(size: 12.5, weight: .semibold))
                    if tools.isBusy && tools.activity == .installing {
                        HStack(spacing: 6) {
                            ProgressView().controlSize(.small)
                            Text("正在通过 Homebrew 安装 gallery-dl…")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                        }
                    } else if dependencies.snapshot.hasBrew {
                        Text("gallery-dl 是下载引擎。本应用不会内置或伪装 Instagram 登录。")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    } else {
                        Text("未检测到 Homebrew。请先安装 Homebrew（brew.sh），再安装 gallery-dl；应用不会静默执行来源不明的安装脚本。")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                Spacer()

                if !tools.isBusy {
                    if dependencies.snapshot.hasBrew {
                        Button("安装 gallery-dl") {
                            model.installGalleryDL()
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                    }
                    Button("查看说明") {
                        model.showToolSheet = true
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    Button {
                        Task { await model.refreshDependencies() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .help("重新检测依赖")
                }
            }

            if let last = tools.logLines.last, tools.isBusy {
                Text(last)
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color.orange.opacity(0.10))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.orange.opacity(0.30), lineWidth: 1)
        )
    }
}
