import SwiftUI
import AppKit
import InstagramDownloaderCore

struct QueueSectionView: View {
    @ObservedObject var manager: DownloadManager
    @ObservedObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header

            if manager.queuePaused {
                PauseBanner(manager: manager, model: model)
            }

            if let current = manager.currentJob, current.state == .running {
                ActiveDownloadCard(job: current, manager: manager)
            }

            if manager.jobs.isEmpty {
                EmptyQueueView()
            } else {
                LazyVStack(spacing: 8) {
                    ForEach(manager.jobs) { job in
                        JobRow(job: job, manager: manager, model: model)
                    }
                }
            }
        }
        .card()
    }

    private var header: some View {
        let summary = manager.summary
        return HStack(spacing: 8) {
            Label("下载队列", systemImage: "list.bullet.rectangle")
                .font(.system(size: 13, weight: .semibold))

            if !manager.jobs.isEmpty {
                Text("\(manager.jobs.count)")
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.primary.opacity(0.06), in: Capsule())
            }

            if summary.images > 0 {
                CountChip(icon: "photo", text: "已下载 \(summary.images) 张")
            }
            if summary.skipped > 0 {
                CountChip(icon: "arrow.right.to.line", text: "跳过 \(summary.skipped)")
            }

            Spacer()

            if summary.failed > 0 || summary.paused > 0 {
                Button {
                    model.retryAllFailedJobs()
                } label: {
                    Label("重试失败", systemImage: "arrow.clockwise")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            if summary.completed + summary.cancelled > 0 {
                Button("清除已结束") {
                    model.clearFinishedJobs()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            if summary.running + summary.queued + summary.paused > 0 {
                Button("全部取消") {
                    model.cancelAllJobs()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .tint(.red)
            }
        }
    }
}

private struct PauseBanner: View {
    @ObservedObject var manager: DownloadManager
    @ObservedObject var model: AppModel

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "pause.circle.fill")
                .foregroundStyle(.orange)
                .font(.system(size: 18))
            VStack(alignment: .leading, spacing: 5) {
                Text("队列已暂停")
                    .font(.system(size: 12, weight: .semibold))
                Text(manager.pauseReason ?? "遇到平台限制或登录问题，请处理后继续。")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 6) {
                Button("在浏览器登录") {
                    model.openLoginPage()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                Button("恢复队列") {
                    model.resumeQueue()
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color.orange.opacity(0.10))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.orange.opacity(0.28), lineWidth: 1)
        )
    }
}

private struct ActiveDownloadCard: View {
    let job: DownloadJob
    @ObservedObject var manager: DownloadManager

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                ProgressView()
                    .controlSize(.small)
                Text("正在下载")
                    .font(.system(size: 12, weight: .semibold))
                Text(job.title)
                    .font(.system(size: 12))
                    .lineLimit(1)
                    .foregroundStyle(.secondary)
                Spacer()
                if job.cancelRequested {
                    Text("正在取消…")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                } else {
                    Button("取消") {
                        manager.cancel(jobID: job.id)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                    .tint(.red)
                }
            }

            ProgressView()
                .progressViewStyle(.linear)
                .tint(.accentColor)

            HStack(spacing: 8) {
                if job.downloadedImages > 0 {
                    CountChip(icon: "photo", text: "图片 \(job.downloadedImages)")
                }
                if job.downloadedVideos > 0 {
                    CountChip(icon: "film", text: "视频 \(job.downloadedVideos)")
                }
                if job.skippedFiles > 0 {
                    CountChip(icon: "arrow.right.to.line", text: "跳过 \(job.skippedFiles)")
                }
                if let file = job.currentFile {
                    Text(file)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                } else {
                    Text("正在解析帖子…")
                        .font(.system(size: 10.5))
                        .foregroundStyle(.tertiary)
                }
                Spacer()
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color.accentColor.opacity(0.07))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.accentColor.opacity(0.18), lineWidth: 1)
        )
    }
}

private struct EmptyQueueView: View {
    var body: some View {
        VStack(spacing: 7) {
            Image(systemName: "tray")
                .font(.system(size: 26, weight: .light))
                .foregroundStyle(.tertiary)
            Text("下载队列为空")
                .font(.system(size: 12.5, weight: .medium))
            Text("粘贴帖子链接或输入主页用户名，然后开始下载。")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 26)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color.primary.opacity(0.025))
        )
    }
}

private struct JobRow: View {
    let job: DownloadJob
    @ObservedObject var manager: DownloadManager
    @ObservedObject var model: AppModel

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: job.cancelRequested ? "stop.circle" : job.state.systemImage)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(job.state.tint)
                .frame(width: 20, height: 22)

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(job.title)
                        .font(.system(size: 12.5, weight: .semibold))
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    StatusBadge(
                        text: job.cancelRequested ? "正在取消" : job.state.displayName,
                        tint: job.state.tint,
                        icon: job.cancelRequested ? "stop" : job.state.systemImage
                    )
                }

                Text(job.subtitle)
                    .font(.system(size: 10.5))
                    .foregroundStyle(.tertiary)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    if job.downloadedImages > 0 {
                        CountChip(icon: "photo", text: "\(job.downloadedImages)")
                    }
                    if job.downloadedVideos > 0 {
                        CountChip(icon: "film", text: "\(job.downloadedVideos)")
                    }
                    if job.skippedFiles > 0 {
                        CountChip(icon: "arrow.right.to.line", text: "跳过 \(job.skippedFiles)")
                    }
                    if let file = job.currentFile, job.state == .running || job.state == .paused {
                        Text(file)
                            .font(.system(size: 10, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }

                if let message = job.statusMessage, !message.isEmpty {
                    Text(message)
                        .font(.system(size: 10.5))
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if let failure = job.failureMessage, job.state == .failed || job.state == .paused {
                    Text(failure)
                        .font(.system(size: 10.5))
                        .foregroundStyle(.red)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if job.state == .running {
                    ProgressView()
                        .progressViewStyle(.linear)
                        .controlSize(.small)
                        .tint(.accentColor)
                        .padding(.top, 2)
                }
            }

            VStack(spacing: 4) {
                actionButtons
            }
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(backgroundTint)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(borderTint, lineWidth: 1)
        )
        .contextMenu {
            contextMenu
        }
        .animation(.easeInOut(duration: 0.18), value: job.state)
    }

    @ViewBuilder
    private var actionButtons: some View {
        switch job.state {
        case .running:
            if !job.cancelRequested {
                IconButton(systemImage: "xmark.circle", help: "取消下载", tint: .red) {
                    manager.cancel(jobID: job.id)
                }
            }
        case .queued:
            IconButton(systemImage: "xmark.circle", help: "取消", tint: .secondary) {
                manager.cancel(jobID: job.id)
            }
        case .failed, .paused:
            IconButton(systemImage: "arrow.clockwise", help: "重试", tint: .accentColor) {
                manager.retry(jobID: job.id)
            }
            IconButton(systemImage: "folder", help: "打开目录", tint: .secondary) {
                model.openFolder(for: job)
            }
        case .completed:
            IconButton(systemImage: "arrow.clockwise", help: "重新下载（恢复已删除文件）", tint: .secondary) {
                model.redownloadJob(job.id)
            }
            IconButton(systemImage: "folder", help: "打开文件所在目录", tint: .accentColor) {
                model.openFolder(for: job)
            }
        case .cancelled:
            IconButton(systemImage: "arrow.clockwise", help: "重新下载", tint: .accentColor) {
                manager.retry(jobID: job.id)
            }
        }
    }

    @ViewBuilder
    private var contextMenu: some View {
        if job.state == .failed || job.state == .paused || job.state == .cancelled {
            Button("重试") { manager.retry(jobID: job.id) }
        }
        if job.state == .completed {
            Button("重新下载（恢复已删除文件）") { model.redownloadJob(job.id) }
        }
        if job.state == .running || job.state == .queued || job.state == .paused {
            Button("取消") { manager.cancel(jobID: job.id) }
        }
        Button("打开目录") { model.openFolder(for: job) }
        Button("复制原始链接") {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(job.request.sourceURL, forType: .string)
        }
        if job.state != .running {
            Divider()
            Button("从队列移除") { manager.remove(jobID: job.id) }
        }
    }

    private var backgroundTint: Color {
        switch job.state {
        case .running: return Color.accentColor.opacity(0.055)
        case .failed: return Color.red.opacity(0.05)
        case .paused: return Color.orange.opacity(0.06)
        case .completed: return Color.green.opacity(0.035)
        default: return Color.primary.opacity(0.025)
        }
    }

    private var borderTint: Color {
        switch job.state {
        case .running: return Color.accentColor.opacity(0.18)
        case .failed: return Color.red.opacity(0.18)
        case .paused: return Color.orange.opacity(0.22)
        default: return Color.primary.opacity(0.06)
        }
    }
}
