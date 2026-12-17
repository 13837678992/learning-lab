import Foundation

/// Builds user-facing notification content for clipboard-triggered downloads.
/// Kept pure so the gating rules (only clipboard-origin jobs notify) can be
/// unit tested without the system notification center.
public enum AutoDownloadNotification {
    public enum Content: Equatable, Sendable {
        case enqueued(count: Int)
        case completed(title: String, images: Int, videos: Int, skipped: Int)
        case failed(title: String, reason: String)

        public var title: String {
            switch self {
            case .enqueued: return "已加入下载队列"
            case .completed: return "下载完成"
            case .failed: return "下载失败"
            }
        }

        public var body: String {
            switch self {
            case .enqueued(let count):
                return count == 1
                    ? "检测到 Instagram 链接，已加入下载队列。"
                    : "检测到 \(count) 个 Instagram 链接，已加入下载队列。"

            case .completed(let title, let images, let videos, let skipped):
                var parts: [String] = []
                if images > 0 { parts.append("图片 \(images) 张") }
                if videos > 0 { parts.append("视频 \(videos) 个") }
                if skipped > 0 { parts.append("跳过已存在 \(skipped) 个") }
                let summary = parts.isEmpty ? "没有新的媒体文件" : parts.joined(separator: "，")
                return "\(title)：\(summary)。"

            case .failed(let title, let reason):
                return "\(title)：\(reason)"
            }
        }
    }

    /// Enqueue notification should only be sent when at least one new task was
    /// created; duplicates and non-Instagram content produce no notification.
    public static func enqueued(count: Int) -> Content? {
        guard count > 0 else { return nil }
        return .enqueued(count: count)
    }

    /// Terminal notifications are only for clipboard-origin jobs.
    public static func terminal(for job: DownloadJob) -> Content? {
        guard job.request.origin == .clipboard else { return nil }
        switch job.state {
        case .completed:
            return .completed(
                title: job.title,
                images: job.downloadedImages,
                videos: job.downloadedVideos,
                skipped: job.skippedFiles
            )
        case .failed, .paused:
            let reason = job.failureMessage
                ?? job.failureCategory?.displayName
                ?? "未知错误"
            return .failed(title: job.title, reason: reason)
        case .queued, .running, .cancelled:
            return nil
        }
    }
}
