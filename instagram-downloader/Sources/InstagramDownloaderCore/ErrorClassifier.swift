import Foundation

public enum FailureCategory: String, Codable, Sendable, Equatable {
    case rateLimited
    case loginRequired
    case verificationRequired
    case cookieAccess
    case fileAccess
    case network
    case notFound
    case privateContent
    case videoDependency
    case noMedia
    case toolMissing
    case unsupported
    case unknown

    public var displayName: String {
        switch self {
        case .rateLimited: return "请求过于频繁"
        case .loginRequired: return "登录已失效"
        case .verificationRequired: return "需要账号验证"
        case .cookieAccess: return "Cookie 权限不足"
        case .fileAccess: return "文件权限不足"
        case .network: return "网络错误"
        case .notFound: return "内容不存在"
        case .privateContent: return "无权访问"
        case .videoDependency: return "视频组件缺失"
        case .noMedia: return "没有可下载内容"
        case .toolMissing: return "缺少 gallery-dl"
        case .unsupported: return "不支持的链接"
        case .unknown: return "未知错误"
        }
    }

    public var pausesQueue: Bool {
        switch self {
        case .rateLimited, .loginRequired, .verificationRequired, .cookieAccess:
            return true
        default:
            return false
        }
    }

    public var isRetryable: Bool {
        switch self {
        case .network, .unknown:
            return true
        default:
            return false
        }
    }
}

public struct DownloadFailure: Codable, Equatable, Sendable {
    public let category: FailureCategory
    public let message: String
    public let retryable: Bool
    public let pausesQueue: Bool

    public init(category: FailureCategory, message: String, retryable: Bool, pausesQueue: Bool) {
        self.category = category
        self.message = message
        self.retryable = retryable
        self.pausesQueue = pausesQueue
    }

    public init(category: FailureCategory, message: String) {
        self.init(
            category: category,
            message: message,
            retryable: category.isRetryable,
            pausesQueue: category.pausesQueue
        )
    }
}

public enum ErrorClassifier {
    public struct Context: Sendable {
        public var exitCode: Int32
        public var stderr: String
        public var stdout: String
        public var images: Int
        public var videos: Int
        public var skipped: Int
        public var isProfile: Bool
        public var videosEnabled: Bool
        public var toolMissing: Bool

        public init(
            exitCode: Int32,
            stderr: String,
            stdout: String,
            images: Int,
            videos: Int,
            skipped: Int,
            isProfile: Bool,
            videosEnabled: Bool,
            toolMissing: Bool = false
        ) {
            self.exitCode = exitCode
            self.stderr = stderr
            self.stdout = stdout
            self.images = images
            self.videos = videos
            self.skipped = skipped
            self.isProfile = isProfile
            self.videosEnabled = videosEnabled
            self.toolMissing = toolMissing
        }
    }

    public static func classify(_ context: Context) -> DownloadFailure? {
        if context.toolMissing {
            return DownloadFailure(
                category: .toolMissing,
                message: "未找到 gallery-dl。请在“依赖与更新”中安装，或运行 brew install gallery-dl。"
            )
        }

        let hasOutput = context.images + context.videos + context.skipped > 0
        if context.exitCode == 0 && hasOutput {
            return nil
        }

        let text = (context.stderr + "\n" + context.stdout).lowercased()

        if containsAny(text, ["too many requests", "status 429", " 429 ", "429 too", "rate limit", "rate-limit", "http 429"]) {
            return DownloadFailure(
                category: .rateLimited,
                message: "Instagram 请求过于频繁（HTTP 429）。任务已暂停，请等待一段时间后再继续，勿频繁重试。"
            )
        }

        if containsAny(text, ["challenge_required", "checkpoint", "challenge required", "verify your", "two-factor", "two factor", "2fa", "verification required"]) {
            return DownloadFailure(
                category: .verificationRequired,
                message: "Instagram 要求账号验证。请在对应浏览器中完成验证并重新登录后，再点“重试”。"
            )
        }

        let mentionsCookies = containsAny(text, ["cookie", "keychain", "safe storage", "decrypt"])
        let accessProblem = containsAny(text, [
            "permission denied", "operation not permitted", "not authorized",
            "database is locked", "database disk image is malformed",
            "read-only database", "cannot open database", "sqlite",
            "unable to find chrome cookies", "unable to find edge cookies",
            "unable to find firefox cookies", "unable to find safari cookies",
            "failed to extract cookies", "no cookies for"
        ])
        if mentionsCookies && accessProblem {
            return DownloadFailure(
                category: .cookieAccess,
                message: "无法读取浏览器 Cookie 或未找到可用的 Instagram 登录。请完全退出浏览器后重试，确认已在该浏览器登录 Instagram；若仍失败，请在“系统设置 → 隐私与安全性”中授予权限。软件不会关闭系统安全机制。"
            )
        }

        if containsAny(text, ["redirect to login", "login required", "not logged in", "authentication required", "unauthorized", "login page", "please log in", "status 401", " 401 "]) {
            return DownloadFailure(
                category: .loginRequired,
                message: "登录状态已失效或需要登录。请在对应浏览器中重新登录 Instagram 后，再点“重试”。"
            )
        }

        if containsAny(text, ["yt-dlp", "ytdl"]) && containsAny(text, ["not found", "not installed", "unable", "missing", "failed"]) {
            return DownloadFailure(
                category: .videoDependency,
                message: "视频下载失败：缺少可用的 yt-dlp。请运行 brew install yt-dlp 后重试，或先关闭视频下载。"
            )
        }

        if accessProblem || containsAny(text, ["read-only file system", "no such file or directory", "can't create directory"]) {
            return DownloadFailure(
                category: .fileAccess,
                message: "无法访问保存目录。请检查文件夹是否存在，以及在“系统设置 → 隐私与安全性”中是否允许本应用访问下载文件夹。"
            )
        }

        if containsAny(text, ["challenge", "checkpoint"]) {
            return DownloadFailure(
                category: .verificationRequired,
                message: "Instagram 要求账号验证。请在对应浏览器中完成验证并重新登录后，再点“重试”。"
            )
        }

        if containsAny(text, ["private", "not available", "restricted", "access denied", "forbidden", "status 403", " 403 "]) {
            return DownloadFailure(
                category: .privateContent,
                message: "该内容为私密、受限或无权访问。请先登录并确认你有权查看该帖子。"
            )
        }

        if containsAny(text, ["status 404", " 404 ", "not found", "unable to find", "does not exist", "invalid media", "media not found"]) {
            return DownloadFailure(
                category: .notFound,
                message: "链接无效、帖子不存在或已被删除。"
            )
        }

        if containsAny(text, ["max retries", "connection", "timed out", "timeout", "ssl", "certificate", "network", "name or service not known", "temporary failure", "could not resolve", "getaddrinfo", "nodename nor servname", "connection reset"]) {
            return DownloadFailure(
                category: .network,
                message: "网络连接失败。请检查网络或代理设置后重试。"
            )
        }

        if context.exitCode == 0 {
            let message: String
            if context.isProfile {
                message = "主页中没有找到可下载的内容（可能需要登录，或该主页为空）。"
            } else if !context.videosEnabled {
                message = "未找到可下载的图片。若该帖子只有视频，请在设置中开启视频下载后重试。"
            } else {
                message = "未找到可下载的内容（可能需要登录，或帖子没有媒体文件）。"
            }
            return DownloadFailure(category: .noMedia, message: message)
        }

        let detail = LogSanitizer.summarize(context.stderr.isEmpty ? context.stdout : context.stderr)
        let message = detail.isEmpty
            ? "下载失败（退出码 \(context.exitCode)）。"
            : "下载失败（退出码 \(context.exitCode)）：\(detail)"
        return DownloadFailure(category: .unknown, message: message)
    }

    private static func containsAny(_ text: String, _ needles: [String]) -> Bool {
        needles.contains { text.contains($0) }
    }
}
