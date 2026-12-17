import SwiftUI
import InstagramDownloaderCore

struct ProfileConfirmView: View {
    let pending: PendingProfile
    @ObservedObject var model: AppModel
    @ObservedObject var dependencies: DependencyChecker
    @Environment(\.dismiss) private var dismiss

    @State private var maxPosts: Int
    @State private var includeVideos: Bool

    init(pending: PendingProfile, model: AppModel) {
        self.pending = pending
        self.model = model
        self.dependencies = model.dependencies
        _maxPosts = State(initialValue: pending.suggestedMaxPosts)
        _includeVideos = State(initialValue: pending.suggestedVideos)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                ZStack {
                    Circle()
                        .fill(Color.accentColor.opacity(0.12))
                        .frame(width: 42, height: 42)
                    Image(systemName: "person.crop.circle")
                        .font(.system(size: 21))
                        .foregroundStyle(Color.accentColor)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text("确认主页下载范围")
                        .font(.system(size: 16, weight: .semibold))
                    Text("@\(pending.link.username ?? "unknown")")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
                Spacer()
            }

            VStack(alignment: .leading, spacing: 10) {
                Stepper(value: $maxPosts, in: 1...500) {
                    HStack {
                        Text("最多下载")
                            .font(.system(size: 12.5))
                        Text("\(maxPosts)")
                            .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                            .foregroundStyle(Color.accentColor)
                        Text("条最新帖子")
                            .font(.system(size: 12.5))
                    }
                }

                Toggle(isOn: $includeVideos) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("包含视频 / Reels")
                            .font(.system(size: 12.5, weight: .medium))
                        Text(includeVideos ? "会下载视频文件（需要 yt-dlp 支持）" : "仅下载图片，忽略视频和视频封面")
                            .font(.system(size: 10.5))
                            .foregroundStyle(.secondary)
                    }
                }
                .toggleStyle(.switch)

                if includeVideos && dependencies.snapshot.ytDlp == nil {
                    Label("未检测到 yt-dlp，部分视频可能无法下载。可运行 brew install yt-dlp。",
                          systemImage: "exclamationmark.triangle")
                        .font(.system(size: 10.5))
                        .foregroundStyle(.orange)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(12)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(Color.primary.opacity(0.035))
            )

            VStack(alignment: .leading, spacing: 5) {
                Label("范围说明", systemImage: "info.circle")
                    .font(.system(size: 11.5, weight: .semibold))
                Text(scopeDescription)
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                Text("不会下载快拍、私密内容或你无权访问的内容。请遵守 Instagram 服务条款。")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.tertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Text("保存到 \(AppPaths.displayPath(model.settings.saveDirectory))")
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundStyle(.tertiary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer()
                Button("取消") {
                    model.cancelPendingProfile()
                    dismiss()
                }
                .keyboardShortcut(.cancelAction)
                Button("开始下载") {
                    model.confirmProfile(maxPosts: maxPosts, includeVideos: includeVideos)
                    dismiss()
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(width: 500)
    }

    private var scopeDescription: String {
        let media = includeVideos ? "帖子（含视频）" : "图片帖子"
        return "将访问 @\(pending.link.username ?? "") 的\(media)列表，按发布日期从新到旧最多处理 \(maxPosts) 条；每条帖子的多图会按原始顺序完整下载。"
    }
}
