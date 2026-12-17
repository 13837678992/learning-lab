import Foundation

public enum JobState: String, Codable, Sendable, Equatable {
    case queued
    case running
    case completed
    case failed
    case paused
    case cancelled

    public var displayName: String {
        switch self {
        case .queued: return "排队中"
        case .running: return "下载中"
        case .completed: return "已完成"
        case .failed: return "失败"
        case .paused: return "已暂停"
        case .cancelled: return "已取消"
        }
    }

    public var isTerminal: Bool {
        switch self {
        case .completed, .failed, .cancelled: return true
        case .queued, .running, .paused: return false
        }
    }

    public var isActive: Bool { self == .running }
}

public struct DownloadJob: Identifiable, Codable, Equatable, Sendable {
    public let id: UUID
    public var request: DownloadRequest
    public var state: JobState
    public var attempts: Int
    public var cancelRequested: Bool

    public var downloadedImages: Int
    public var downloadedVideos: Int
    public var skippedFiles: Int
    public var plannedFiles: Int
    public var currentFile: String?
    public var resolvedUsername: String?
    public var outputDirectories: [String]
    public var statusMessage: String?
    public var failureCategory: FailureCategory?
    public var failureMessage: String?

    public var createdAt: Date
    public var startedAt: Date?
    public var finishedAt: Date?

    // Counters accumulated across automatic retries for this UI job.
    public var runBaseImages: Int
    public var runBaseVideos: Int
    public var runBaseSkipped: Int

    public init(request: DownloadRequest, now: Date = Date()) {
        self.id = UUID()
        self.request = request
        self.state = .queued
        self.attempts = 0
        self.cancelRequested = false
        self.downloadedImages = 0
        self.downloadedVideos = 0
        self.skippedFiles = 0
        self.plannedFiles = 0
        self.currentFile = nil
        self.resolvedUsername = request.username
        self.outputDirectories = []
        self.statusMessage = nil
        self.failureCategory = nil
        self.failureMessage = nil
        self.createdAt = now
        self.startedAt = nil
        self.finishedAt = nil
        self.runBaseImages = 0
        self.runBaseVideos = 0
        self.runBaseSkipped = 0
    }

    public var title: String {
        if request.kind == .post, let username = resolvedUsername, !username.isEmpty {
            return "@\(username) · \(request.displayName)"
        }
        return request.displayName
    }

    public var subtitle: String {
        switch request.kind {
        case .post:
            let type = request.shortcode.map { "帖子 \($0)" } ?? "帖子"
            return "\(type) · 顺序下载"
        case .profile:
            if let maxPosts = request.maxPosts {
                let media = request.options.downloadVideos ? "含视频" : "仅图片"
                return "主页最新 \(maxPosts) 条帖子 · \(media)"
            }
            return "主页"
        }
    }

    public var totalFiles: Int { downloadedImages + downloadedVideos }
    public var isFinishedSuccessfully: Bool { state == .completed }

    public var lastOutputDirectory: URL? {
        guard let relative = outputDirectories.last else { return nil }
        return request.options.saveDirectoryURL.appendingPathComponent(relative, isDirectory: true)
    }

    public var saveDirectoryURL: URL { request.options.saveDirectoryURL }

    public static let imageExtensions: Set<String> = [
        "jpg", "jpeg", "png", "webp", "heic", "heif", "gif", "bmp", "tif", "tiff", "avif"
    ]
    public static let videoExtensions: Set<String> = [
        "mp4", "mov", "m4v", "webm", "mkv", "avi"
    ]

    public static func mediaKind(forFilename filename: String) -> MediaKind {
        let ext = (filename as NSString).pathExtension.lowercased()
        if imageExtensions.contains(ext) { return .image }
        if videoExtensions.contains(ext) { return .video }
        return .other
    }

    public enum MediaKind: Sendable {
        case image
        case video
        case other
    }
}

public struct DirectorySecurity {
    /// Replaces path separators so a progress record can never escape the
    /// configured save directory when we construct a folder URL from it.
    public static func safeSegment(_ value: String) -> String {
        let forbidden = CharacterSet(charactersIn: "/\\\0:")
        var result = ""
        for scalar in value.unicodeScalars {
            result.unicodeScalars.append(forbidden.contains(scalar) ? "_" : scalar)
        }
        let trimmed = result.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed == "." || trimmed == ".." || trimmed.isEmpty { return "_" }
        return trimmed
    }
}
