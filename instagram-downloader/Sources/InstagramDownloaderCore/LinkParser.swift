import Foundation

/// The two kinds of downloads this app supports.
public enum DownloadKind: String, Codable, Sendable, Equatable {
    case post
    case profile
}

/// Instagram post URL family. Reels and TV links are video-only.
public enum PostType: String, Codable, Sendable, Equatable {
    case post
    case reel
    case tv

    public var isVideoOnly: Bool {
        self == .reel || self == .tv
    }
}

public struct ParsedInstagramLink: Codable, Sendable, Equatable, Identifiable {
    public var id: String { canonicalURL }

    public let kind: DownloadKind
    public let canonicalURL: String
    public let shortcode: String?
    public let username: String?
    public let postType: PostType?

    public init(
        kind: DownloadKind,
        canonicalURL: String,
        shortcode: String? = nil,
        username: String? = nil,
        postType: PostType? = nil
    ) {
        self.kind = kind
        self.canonicalURL = canonicalURL
        self.shortcode = shortcode
        self.username = username
        self.postType = postType
    }

    public var displayName: String {
        switch kind {
        case .profile:
            return username.map { "@\($0) 的主页" } ?? "Instagram 主页"
        case .post:
            if let postType, postType != .post {
                return "\(postType.displayName) \(shortcode ?? "")"
            }
            return "帖子 \(shortcode ?? "")"
        }
    }
}

extension PostType {
    public var displayName: String {
        switch self {
        case .post: return "帖子"
        case .reel: return "Reel"
        case .tv: return "视频"
        }
    }
}

public enum LinkParseError: Error, Equatable, Sendable, LocalizedError {
    case empty
    case notHTTPS
    case notInstagram
    case unsupportedPath
    case invalidShortcode
    case invalidUsername
    case videoOnlyLink

    public var errorDescription: String? {
        switch self {
        case .empty:
            return "链接为空"
        case .notHTTPS:
            return "仅支持 HTTPS 链接"
        case .notInstagram:
            return "不是 Instagram 官方链接"
        case .unsupportedPath:
            return "不支持的 Instagram 链接类型"
        case .invalidShortcode:
            return "帖子短代码无效"
        case .invalidUsername:
            return "Instagram 用户名或主页链接无效"
        case .videoOnlyLink:
            return "该链接是视频/Reel，当前设置为仅下载图片"
        }
    }
}

public struct BatchLineError: Identifiable, Equatable, Sendable {
    public let id: Int
    public let line: Int
    public let text: String
    public let error: LinkParseError

    public init(line: Int, text: String, error: LinkParseError) {
        self.id = line
        self.line = line
        self.text = text
        self.error = error
    }

    public var message: String { "第 \(line) 行：\(error.localizedDescription)" }
}

public struct BatchParseResult: Sendable, Equatable {
    public var links: [ParsedInstagramLink]
    public var errors: [BatchLineError]

    public init(links: [ParsedInstagramLink] = [], errors: [BatchLineError] = []) {
        self.links = links
        self.errors = errors
    }

    public var isEmpty: Bool { links.isEmpty && errors.isEmpty }
}

/// Strict parser for Instagram links. It never guesses and only accepts
/// canonical Instagram HTTPS hosts and known post/profile URL shapes.
public enum LinkParser {
    private static let allowedHosts: Set<String> = [
        "instagram.com", "www.instagram.com", "m.instagram.com"
    ]

    private static let postSegments: Set<String> = ["p", "reel", "reels", "tv", "share"]

    private static let reservedUsernames: Set<String> = [
        "p", "reel", "reels", "tv", "share", "explore", "stories", "accounts",
        "about", "legal", "privacy", "help", "api", "web", "developer",
        "developers", "challenge", "session", "oauth", "settings", "direct",
        "notifications", "s", "static", "www", "emails", "your_activity",
        "download", "audio", "ar", "locations", "tags", "invites", "legal"
    ]

    public static func parse(_ raw: String) -> Result<ParsedInstagramLink, LinkParseError> {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return .failure(.empty) }

        guard let components = URLComponents(string: trimmed) else {
            return .failure(.notHTTPS)
        }
        guard components.scheme?.lowercased() == "https" else {
            return .failure(.notHTTPS)
        }
        guard components.user == nil, components.password == nil else {
            return .failure(.notInstagram)
        }
        guard let host = components.host?.lowercased(), allowedHosts.contains(host) else {
            return .failure(.notInstagram)
        }
        guard components.port == nil || components.port == 443 else {
            return .failure(.notInstagram)
        }

        let path = components.path
        guard !path.contains("%") else { return .failure(.unsupportedPath) }
        let parts = path.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        guard !parts.isEmpty else { return .failure(.unsupportedPath) }

        if parts[0] == "share" {
            return parseShare(parts: parts, host: host)
        }

        if let recognized = parsePostOrProfile(parts: parts, host: host) {
            return .success(recognized)
        }
        return .failure(.unsupportedPath)
    }

    private static func parseShare(parts: [String], host: String) -> Result<ParsedInstagramLink, LinkParseError> {
        // /share/CODE, /share/p/CODE, /share/reel/CODE, /share/tv/CODE
        if parts.count == 2 {
            guard isValidShortcode(parts[1]) else { return .failure(.invalidShortcode) }
            return .success(ParsedInstagramLink(
                kind: .post,
                canonicalURL: "https://www.instagram.com/share/\(parts[1])/",
                shortcode: parts[1],
                postType: .post
            ))
        }
        if parts.count == 3, ["p", "reel", "reels", "tv"].contains(parts[1]) {
            guard isValidShortcode(parts[2]) else { return .failure(.invalidShortcode) }
            let type = postType(for: parts[1])
            return .success(ParsedInstagramLink(
                kind: .post,
                canonicalURL: "https://www.instagram.com\(canonicalPostPath(type: type, shortcode: parts[2]))",
                shortcode: parts[2],
                postType: type
            ))
        }
        return .failure(.unsupportedPath)
    }

    private static func parsePostOrProfile(parts: [String], host: String) -> ParsedInstagramLink? {
        // /p/CODE, /reel/CODE, ...
        if parts.count == 2, postSegments.contains(parts[0]), parts[0] != "share" {
            let type = postType(for: parts[0])
            guard isValidShortcode(parts[1]) else { return nil }
            return ParsedInstagramLink(
                kind: .post,
                canonicalURL: "https://www.instagram.com\(canonicalPostPath(type: type, shortcode: parts[1]))",
                shortcode: parts[1],
                postType: type
            )
        }

        // /username/p/CODE (legacy links)
        if parts.count == 3, !reservedUsernames.contains(parts[0].lowercased()),
           isValidUsername(parts[0]), postSegments.contains(parts[1]) {
            let type = postType(for: parts[1])
            guard isValidShortcode(parts[2]) else { return nil }
            return ParsedInstagramLink(
                kind: .post,
                canonicalURL: "https://www.instagram.com\(canonicalPostPath(type: type, shortcode: parts[2]))",
                shortcode: parts[2],
                postType: type
            )
        }

        // /username/  (profile)
        guard parts.count == 1 else { return nil }
        let username = parts[0]
        guard isValidUsername(username),
              !reservedUsernames.contains(username.lowercased()) else {
            return nil
        }
        return ParsedInstagramLink(
            kind: .profile,
            canonicalURL: "https://www.instagram.com/\(username)/",
            username: username
        )
    }

    private static func postType(for segment: String) -> PostType {
        switch segment {
        case "reel", "reels": return .reel
        case "tv": return .tv
        default: return .post
        }
    }

    private static func canonicalPostPath(type: PostType, shortcode: String) -> String {
        switch type {
        case .post: return "/p/\(shortcode)/"
        case .reel: return "/reel/\(shortcode)/"
        case .tv: return "/tv/\(shortcode)/"
        }
    }

    private static func isValidShortcode(_ value: String) -> Bool {
        guard (1...64).contains(value.count) else { return false }
        return value.unicodeScalars.allSatisfy {
            CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_"
        }
    }

    private static func isValidUsername(_ value: String) -> Bool {
        guard (1...30).contains(value.count) else { return false }
        guard !value.hasPrefix("."), !value.hasSuffix(".") else { return false }
        return value.unicodeScalars.allSatisfy {
            CharacterSet.alphanumerics.contains($0) || $0 == "." || $0 == "_"
        }
    }

    /// Parses a profile input that may be either a full URL or `@username`.
    public static func parseProfile(_ raw: String) -> Result<ParsedInstagramLink, LinkParseError> {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return .failure(.empty) }
        if trimmed.contains("://") || trimmed.contains("instagram.com") {
            return parse(trimmed).flatMap { link in
                link.kind == .profile ? .success(link) : .failure(.invalidUsername)
            }
        }
        let username = trimmed.hasPrefix("@") ? String(trimmed.dropFirst()) : trimmed
        guard isValidUsername(username),
              !reservedUsernames.contains(username.lowercased()) else {
            return .failure(.invalidUsername)
        }
        return .success(ParsedInstagramLink(
            kind: .profile,
            canonicalURL: "https://www.instagram.com/\(username)/",
            username: username
        ))
    }

    public static func parseBatch(_ text: String, videosEnabled: Bool = true) -> BatchParseResult {
        var result = BatchParseResult()
        for (index, rawLine) in text.components(separatedBy: .newlines).enumerated() {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            switch parse(line) {
            case .success(let link):
                if let issue = validateForDownload(link, videosEnabled: videosEnabled) {
                    result.errors.append(BatchLineError(line: index + 1, text: line, error: issue))
                } else {
                    result.links.append(link)
                }
            case .failure(let error):
                result.errors.append(BatchLineError(line: index + 1, text: line, error: error))
            }
        }
        return result
    }

    public static func validateForDownload(_ link: ParsedInstagramLink, videosEnabled: Bool) -> LinkParseError? {
        if link.kind == .post, link.postType?.isVideoOnly == true, !videosEnabled {
            return .videoOnlyLink
        }
        return nil
    }
}
