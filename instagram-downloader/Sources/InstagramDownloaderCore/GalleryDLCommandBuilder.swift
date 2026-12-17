import Foundation

public enum CommandBuilderError: Error, LocalizedError, Equatable {
    case invalidExecutable(String)
    case invalidTargetURL(String)
    case invalidProgressPath(String)
    case invalidSaveDirectory(String)

    public var errorDescription: String? {
        switch self {
        case .invalidExecutable(let path):
            return "gallery-dl 路径无效：\(path)"
        case .invalidTargetURL(let url):
            return "下载地址不是合法的 Instagram HTTPS 链接：\(url)"
        case .invalidProgressPath(let path):
            return "进度文件路径无效：\(path)"
        case .invalidSaveDirectory(let path):
            return "保存目录无效：\(path)"
        }
    }
}

public struct GalleryDLCommand: Equatable, Sendable {
    public let executableURL: URL
    public let arguments: [String]
    public let summary: String

    public init(executableURL: URL, arguments: [String], summary: String) {
        self.executableURL = executableURL
        self.arguments = arguments
        self.summary = summary
    }
}

/// Builds gallery-dl argv explicitly. Nothing is ever handed to a shell.
public enum GalleryDLCommandBuilder {
    public static let nestedFilenameFormat = "{num:02}.{extension}"
    public static let unifiedFilenameFormat = "{username}_{post_id}_{num:02}.{extension}"
    public static let nestedProgressFormat = "P|{username}|{post_id}|{num}|{count}|{num:02}.{extension}"
    public static let nestedCompletedFormat = "A|{username}|{post_id}|{num}|{count}|{num:02}.{extension}"
    public static let unifiedProgressFormat = "P|{username}|{post_id}|{num}|{count}|{username}_{post_id}_{num:02}.{extension}"
    public static let unifiedCompletedFormat = "A|{username}|{post_id}|{num}|{count}|{username}_{post_id}_{num:02}.{extension}"

    public static func filenameFormat(unified: Bool) -> String {
        unified ? unifiedFilenameFormat : nestedFilenameFormat
    }

    public static func progressFormat(unified: Bool) -> String {
        unified ? unifiedProgressFormat : nestedProgressFormat
    }

    public static func completedFormat(unified: Bool) -> String {
        unified ? unifiedCompletedFormat : nestedCompletedFormat
    }

    public static func make(
        request: DownloadRequest,
        progressFilePath: String
    ) throws -> GalleryDLCommand {
        let fm = FileManager.default
        let executablePath = request.options.galleryDLPath
        guard !executablePath.isEmpty, fm.isExecutableFile(atPath: executablePath) else {
            throw CommandBuilderError.invalidExecutable(executablePath)
        }
        guard progressFilePath.hasPrefix("/") else {
            throw CommandBuilderError.invalidProgressPath(progressFilePath)
        }
        guard request.options.saveDirectoryURL.path.hasPrefix("/") else {
            throw CommandBuilderError.invalidSaveDirectory(request.options.saveDirectory)
        }
        guard isValidTarget(request.targetURL) else {
            throw CommandBuilderError.invalidTargetURL(request.targetURL)
        }

        let saveDirectory = request.options.saveDirectoryURL
        let unified = request.options.unifiedDirectory
        let archivePath = AppPaths.archiveURL(
            forSaveDirectory: saveDirectory,
            unifiedDirectory: unified
        ).path
        let filename = filenameFormat(unified: unified)

        var args: [String] = [
            "--config-ignore",
            "--no-input",
            "--no-colors",
            "--retries", String(max(0, request.options.httpRetries)),
            "--http-timeout", "30",
            "--sleep", request.options.sleepSeconds,
            "--sleep-429", request.options.sleep429Seconds
        ]

        if unified {
            // -D / --directory sets base-directory and clears the directory
            // format, so gallery-dl writes directly into the save root.
            args += ["--directory", saveDirectory.path]
        } else {
            args += [
                "--destination", saveDirectory.path,
                "--option", "directory=[\"{username}\",\"{post_id}\"]"
            ]
        }

        // redownloadMode is an explicit user action: skip the archive so a
        // deleted file can be restored. Existing files are still skipped by
        // gallery-dl's normal exists() check (never overwritten).
        if request.redownloadMode != true {
            args += ["--download-archive", archivePath]
        }

        args += [
            "--cookies-from-browser",
            request.options.browser.cookieSpecification(profile: request.options.browserProfile),
            // Nested: Instagram/<username>/<post_id>/01.jpg
            // Unified: Instagram/<username>_<post_id>_01.jpg
            "--filename", filename,
            // Image-only by default. Covers/audio/standalone previews are never
            // downloaded unless the user explicitly enables video.
            "--option", "extractor.instagram.videos=\(request.options.downloadVideos ? "true" : "false")",
            "--option", "extractor.instagram.previews=false",
            "--option", "extractor.instagram.covers=false",
            "--option", "extractor.instagram.audio=false"
        ]

        if let maxPosts = request.maxPosts {
            args += ["--option", "extractor.instagram.max-posts=\(maxPosts)"]
        }

        args += [
            "--Print-to-file", progressFormat(unified: unified), progressFilePath,
            "--Print-to-file", completedFormat(unified: unified), progressFilePath,
            request.targetURL
        ]

        return GalleryDLCommand(
            executableURL: URL(fileURLWithPath: executablePath),
            arguments: args,
            summary: "gallery-dl · \(request.kind == .profile ? "主页" : "帖子") · \(request.sourceURL)"
        )
    }

    private static func isValidTarget(_ raw: String) -> Bool {
        guard let components = URLComponents(string: raw),
              components.scheme?.lowercased() == "https",
              components.user == nil,
              components.password == nil,
              components.query == nil,
              components.fragment == nil,
              let host = components.host?.lowercased() else {
            return false
        }
        let allowed: Set<String> = ["instagram.com", "www.instagram.com", "m.instagram.com"]
        guard allowed.contains(host) else { return false }
        return components.path.hasPrefix("/")
    }
}
