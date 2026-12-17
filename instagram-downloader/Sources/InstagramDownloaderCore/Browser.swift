import Foundation

public enum BrowserKind: String, Codable, Sendable, Equatable, CaseIterable, Identifiable {
    case chrome
    case safari
    case firefox
    case edge

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .chrome: return "Chrome"
        case .safari: return "Safari"
        case .firefox: return "Firefox"
        case .edge: return "Edge"
        }
    }

    public var supportsProfiles: Bool {
        self != .safari
    }

    /// Bundle identifier used to open the browser for re-login.
    public var bundleIdentifier: String {
        switch self {
        case .chrome: return "com.google.Chrome"
        case .safari: return "com.apple.Safari"
        case .firefox: return "org.mozilla.firefox"
        case .edge: return "com.microsoft.edgemac"
        }
    }

    public var profileRoot: URL? {
        let base = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support", isDirectory: true)
        switch self {
        case .chrome:
            return base.appendingPathComponent("Google/Chrome", isDirectory: true)
        case .edge:
            return base.appendingPathComponent("Microsoft Edge", isDirectory: true)
        case .firefox:
            return base.appendingPathComponent("Firefox", isDirectory: true)
        case .safari:
            return nil
        }
    }
}

public struct BrowserProfile: Identifiable, Hashable, Sendable {
    /// Value passed to gallery-dl after `:`.
    public let id: String
    public let displayName: String
    public let detail: String?

    public init(id: String, displayName: String, detail: String? = nil) {
        self.id = id
        self.displayName = displayName
        self.detail = detail
    }
}

/// Reads only non-sensitive browser profile metadata (names and directory keys).
/// It never opens cookie databases.
public enum BrowserProfileDetector {
    public static func profiles(for browser: BrowserKind, fileManager: FileManager = .default) -> [BrowserProfile] {
        switch browser {
        case .safari:
            return []
        case .chrome, .edge:
            return chromiumProfiles(for: browser, fileManager: fileManager)
        case .firefox:
            return firefoxProfiles(fileManager: fileManager)
        }
    }

    private struct LocalState: Decodable {
        struct ProfileInfo: Decodable {
            let name: String?
        }
        struct Profile: Decodable {
            let infoCache: [String: ProfileInfo]?

            enum CodingKeys: String, CodingKey {
                case infoCache = "info_cache"
            }
        }
        let profile: Profile?
    }

    private static func chromiumProfiles(for browser: BrowserKind, fileManager: FileManager) -> [BrowserProfile] {
        guard let root = browser.profileRoot else { return [] }
        let localStateURL = root.appendingPathComponent("Local State")
        var names: [String: String] = [:]
        if let data = try? Data(contentsOf: localStateURL),
           let state = try? JSONDecoder().decode(LocalState.self, from: data),
           let cache = state.profile?.infoCache {
            for (key, info) in cache {
                if let name = info.name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
                    names[key] = name
                }
            }
        }

        let directoryKeys: [String]
        if let entries = try? fileManager.contentsOfDirectory(
            at: root,
            includingPropertiesForKeys: [.isDirectoryKey],
            options: [.skipsHiddenFiles]
        ) {
            directoryKeys = entries.compactMap { url in
                let isDir = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                guard isDir else { return nil }
                let name = url.lastPathComponent
                guard name == "Default" || name.hasPrefix("Profile ") else { return nil }
                return name
            }
        } else {
            directoryKeys = []
        }

        let keys = Set(directoryKeys).union(names.keys)
        return keys.map { key in
            let display = names[key] ?? (key == "Default" ? "默认配置文件" : key)
            return BrowserProfile(id: key, displayName: display, detail: key)
        }
        .sorted { lhs, rhs in
            if lhs.id == "Default" { return true }
            if rhs.id == "Default" { return false }
            return lhs.displayName.localizedStandardCompare(rhs.displayName) == .orderedAscending
        }
    }

    private static func firefoxProfiles(fileManager: FileManager) -> [BrowserProfile] {
        guard let root = BrowserKind.firefox.profileRoot else { return [] }
        let iniURL = root.appendingPathComponent("profiles.ini")
        guard let text = try? String(contentsOf: iniURL, encoding: .utf8) else { return [] }

        var section = ""
        var current: [String: String] = [:]
        var profiles: [BrowserProfile] = []

        func flush() {
            guard section.hasPrefix("Profile") else { return }
            guard let path = current["Path"], !path.isEmpty else { return }
            let name = (current["Name"]?.isEmpty == false ? current["Name"] : nil)
                ?? URL(fileURLWithPath: path).lastPathComponent
            profiles.append(BrowserProfile(id: path, displayName: name, detail: path))
            current = [:]
        }

        for raw in text.components(separatedBy: .newlines) {
            let line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.hasPrefix("[") && line.hasSuffix("]") {
                flush()
                section = String(line.dropFirst().dropLast())
                continue
            }
            guard section.hasPrefix("Profile"), let eq = line.firstIndex(of: "=") else { continue }
            let key = String(line[..<eq]).trimmingCharacters(in: .whitespaces)
            let value = String(line[line.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
            current[key] = value
        }
        flush()

        return profiles.sorted {
            $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending
        }
    }
}

extension BrowserKind {
    /// gallery-dl form: browser/domain[:profile]
    public func cookieSpecification(profile: String?) -> String {
        let trimmed = profile?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let base = "\(rawValue)/instagram.com"
        guard supportsProfiles, !trimmed.isEmpty else { return base }
        return "\(base):\(trimmed)"
    }
}
