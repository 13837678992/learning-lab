import Foundation

public struct AppSettings: Codable, Equatable, Sendable {
    public var saveDirectory: String
    public var browser: BrowserKind
    public var browserProfile: String?
    public var downloadVideos: Bool
    public var autoOpenAfterDownload: Bool
    public var autoRetryCount: Int
    public var profileMaxPosts: Int
    public var customGalleryDLPath: String?
    /// Save all files directly into the download root directory.
    public var unifiedDirectory: Bool
    /// Watch the system clipboard and auto-download copied Instagram post links.
    public var clipboardAutoDownload: Bool

    public init(
        saveDirectory: String = AppPaths.defaultSaveDirectory.path,
        browser: BrowserKind = .chrome,
        browserProfile: String? = nil,
        downloadVideos: Bool = false,
        autoOpenAfterDownload: Bool = false,
        autoRetryCount: Int = 1,
        profileMaxPosts: Int = 20,
        customGalleryDLPath: String? = nil,
        unifiedDirectory: Bool = false,
        clipboardAutoDownload: Bool = false
    ) {
        self.saveDirectory = saveDirectory
        self.browser = browser
        self.browserProfile = browserProfile
        self.downloadVideos = downloadVideos
        self.autoOpenAfterDownload = autoOpenAfterDownload
        self.autoRetryCount = autoRetryCount
        self.profileMaxPosts = profileMaxPosts
        self.customGalleryDLPath = customGalleryDLPath
        self.unifiedDirectory = unifiedDirectory
        self.clipboardAutoDownload = clipboardAutoDownload
    }

    private enum CodingKeys: String, CodingKey {
        case saveDirectory
        case browser
        case browserProfile
        case downloadVideos
        case autoOpenAfterDownload
        case autoRetryCount
        case profileMaxPosts
        case customGalleryDLPath
        case unifiedDirectory
        case clipboardAutoDownload
    }

    /// Backward compatible decoding: settings saved by older versions do not
    /// contain the two new switches, so they default to `false`.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        saveDirectory = try c.decodeIfPresent(String.self, forKey: .saveDirectory)
            ?? AppPaths.defaultSaveDirectory.path
        browser = try c.decodeIfPresent(BrowserKind.self, forKey: .browser) ?? .chrome
        browserProfile = try c.decodeIfPresent(String.self, forKey: .browserProfile)
        downloadVideos = try c.decodeIfPresent(Bool.self, forKey: .downloadVideos) ?? false
        autoOpenAfterDownload = try c.decodeIfPresent(Bool.self, forKey: .autoOpenAfterDownload) ?? false
        autoRetryCount = try c.decodeIfPresent(Int.self, forKey: .autoRetryCount) ?? 1
        profileMaxPosts = try c.decodeIfPresent(Int.self, forKey: .profileMaxPosts) ?? 20
        customGalleryDLPath = try c.decodeIfPresent(String.self, forKey: .customGalleryDLPath)
        unifiedDirectory = try c.decodeIfPresent(Bool.self, forKey: .unifiedDirectory) ?? false
        clipboardAutoDownload = try c.decodeIfPresent(Bool.self, forKey: .clipboardAutoDownload) ?? false
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(saveDirectory, forKey: .saveDirectory)
        try c.encode(browser, forKey: .browser)
        try c.encodeIfPresent(browserProfile, forKey: .browserProfile)
        try c.encode(downloadVideos, forKey: .downloadVideos)
        try c.encode(autoOpenAfterDownload, forKey: .autoOpenAfterDownload)
        try c.encode(autoRetryCount, forKey: .autoRetryCount)
        try c.encode(profileMaxPosts, forKey: .profileMaxPosts)
        try c.encodeIfPresent(customGalleryDLPath, forKey: .customGalleryDLPath)
        try c.encode(unifiedDirectory, forKey: .unifiedDirectory)
        try c.encode(clipboardAutoDownload, forKey: .clipboardAutoDownload)
    }

    public var saveDirectoryURL: URL {
        URL(fileURLWithPath: (saveDirectory as NSString).expandingTildeInPath, isDirectory: true)
    }

    public var normalized: AppSettings {
        var copy = self
        copy.autoRetryCount = min(max(copy.autoRetryCount, 0), 3)
        copy.profileMaxPosts = min(max(copy.profileMaxPosts, 1), 500)
        if copy.saveDirectory.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            copy.saveDirectory = AppPaths.defaultSaveDirectory.path
        }
        return copy
    }
}

public enum SettingsStore {
    private static let key = "app.settings.v1"

    public static func load(defaults: UserDefaults = .standard) -> AppSettings {
        guard let data = defaults.data(forKey: key),
              let settings = try? JSONDecoder().decode(AppSettings.self, from: data) else {
            return AppSettings()
        }
        return settings.normalized
    }

    public static func save(_ settings: AppSettings, defaults: UserDefaults = .standard) {
        guard let data = try? JSONEncoder().encode(settings.normalized) else { return }
        defaults.set(data, forKey: key)
    }
}

public struct DownloadOptions: Codable, Equatable, Sendable {
    public var saveDirectory: String
    public var browser: BrowserKind
    public var browserProfile: String?
    public var downloadVideos: Bool
    public var galleryDLPath: String
    public var autoRetryCount: Int
    public var httpRetries: Int
    public var sleepSeconds: String
    public var sleep429Seconds: String
    /// When true, gallery-dl writes directly to `saveDirectory` with
    /// `用户名_帖子ID_序号.扩展名` filenames instead of nested folders.
    public var unifiedDirectory: Bool

    public init(
        saveDirectory: String,
        browser: BrowserKind,
        browserProfile: String?,
        downloadVideos: Bool,
        galleryDLPath: String,
        autoRetryCount: Int = 1,
        httpRetries: Int = 3,
        sleepSeconds: String = "0.5-1.5",
        sleep429Seconds: String = "5",
        unifiedDirectory: Bool = false
    ) {
        self.saveDirectory = saveDirectory
        self.browser = browser
        self.browserProfile = browserProfile
        self.downloadVideos = downloadVideos
        self.galleryDLPath = galleryDLPath
        self.autoRetryCount = autoRetryCount
        self.httpRetries = httpRetries
        self.sleepSeconds = sleepSeconds
        self.sleep429Seconds = sleep429Seconds
        self.unifiedDirectory = unifiedDirectory
    }

    private enum CodingKeys: String, CodingKey {
        case saveDirectory
        case browser
        case browserProfile
        case downloadVideos
        case galleryDLPath
        case autoRetryCount
        case httpRetries
        case sleepSeconds
        case sleep429Seconds
        case unifiedDirectory
    }

    /// Backward compatible decoding for history entries created before the
    /// unified-directory switch existed.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        saveDirectory = try c.decodeIfPresent(String.self, forKey: .saveDirectory)
            ?? AppPaths.defaultSaveDirectory.path
        browser = try c.decodeIfPresent(BrowserKind.self, forKey: .browser) ?? .chrome
        browserProfile = try c.decodeIfPresent(String.self, forKey: .browserProfile)
        downloadVideos = try c.decodeIfPresent(Bool.self, forKey: .downloadVideos) ?? false
        galleryDLPath = try c.decodeIfPresent(String.self, forKey: .galleryDLPath) ?? "gallery-dl"
        autoRetryCount = try c.decodeIfPresent(Int.self, forKey: .autoRetryCount) ?? 1
        httpRetries = try c.decodeIfPresent(Int.self, forKey: .httpRetries) ?? 3
        sleepSeconds = try c.decodeIfPresent(String.self, forKey: .sleepSeconds) ?? "0.5-1.5"
        sleep429Seconds = try c.decodeIfPresent(String.self, forKey: .sleep429Seconds) ?? "5"
        unifiedDirectory = try c.decodeIfPresent(Bool.self, forKey: .unifiedDirectory) ?? false
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(saveDirectory, forKey: .saveDirectory)
        try c.encode(browser, forKey: .browser)
        try c.encodeIfPresent(browserProfile, forKey: .browserProfile)
        try c.encode(downloadVideos, forKey: .downloadVideos)
        try c.encode(galleryDLPath, forKey: .galleryDLPath)
        try c.encode(autoRetryCount, forKey: .autoRetryCount)
        try c.encode(httpRetries, forKey: .httpRetries)
        try c.encode(sleepSeconds, forKey: .sleepSeconds)
        try c.encode(sleep429Seconds, forKey: .sleep429Seconds)
        try c.encode(unifiedDirectory, forKey: .unifiedDirectory)
    }

    public var saveDirectoryURL: URL {
        URL(fileURLWithPath: (saveDirectory as NSString).expandingTildeInPath, isDirectory: true)
    }

    public static func from(settings: AppSettings, galleryDLPath: String) -> DownloadOptions {
        DownloadOptions(
            saveDirectory: settings.saveDirectory,
            browser: settings.browser,
            browserProfile: settings.browserProfile,
            downloadVideos: settings.downloadVideos,
            galleryDLPath: galleryDLPath,
            autoRetryCount: settings.autoRetryCount,
            unifiedDirectory: settings.unifiedDirectory
        )
    }
}

public enum DownloadOrigin: String, Codable, Sendable, Equatable {
    case manual
    case clipboard
}

public struct DownloadRequest: Codable, Equatable, Sendable, Identifiable {
    public var id: UUID
    public var kind: DownloadKind
    public var sourceURL: String
    public var targetURL: String
    public var displayName: String
    public var username: String?
    public var shortcode: String?
    public var maxPosts: Int?
    public var options: DownloadOptions
    /// Optional for backward compatibility with history saved before v1.1.
    public var origin: DownloadOrigin?
    /// Set only for explicit "重新下载" actions: skips the download archive so
    /// missing files can be restored while existing files are still skipped.
    public var redownloadMode: Bool?

    public init(
        id: UUID = UUID(),
        kind: DownloadKind,
        sourceURL: String,
        targetURL: String,
        displayName: String,
        username: String? = nil,
        shortcode: String? = nil,
        maxPosts: Int? = nil,
        options: DownloadOptions,
        origin: DownloadOrigin? = nil,
        redownloadMode: Bool? = nil
    ) {
        self.id = id
        self.kind = kind
        self.sourceURL = sourceURL
        self.targetURL = targetURL
        self.displayName = displayName
        self.username = username
        self.shortcode = shortcode
        self.maxPosts = maxPosts
        self.options = options
        self.origin = origin
        self.redownloadMode = redownloadMode
    }

    public static func post(
        link: ParsedInstagramLink,
        options: DownloadOptions,
        origin: DownloadOrigin? = nil
    ) -> DownloadRequest {
        DownloadRequest(
            kind: .post,
            sourceURL: link.canonicalURL,
            targetURL: link.canonicalURL,
            displayName: link.displayName,
            username: link.username,
            shortcode: link.shortcode,
            options: options,
            origin: origin
        )
    }

    public static func profile(
        link: ParsedInstagramLink,
        maxPosts: Int,
        options: DownloadOptions
    ) -> DownloadRequest {
        guard let username = link.username else {
            preconditionFailure("profile link without username")
        }
        let feed = options.downloadVideos
            ? "https://www.instagram.com/\(username)/posts/"
            : "https://www.instagram.com/\(username)/photos/"
        return DownloadRequest(
            kind: .profile,
            sourceURL: link.canonicalURL,
            targetURL: feed,
            displayName: "@\(username) 的主页",
            username: username,
            maxPosts: min(max(maxPosts, 1), 500),
            options: options
        )
    }
}
