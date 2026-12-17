import Foundation

public enum AppPaths {
    public static let appName = "Instagram Downloader"
    public static let bundleIdentifier = "com.weicheng.instagram-downloader"

    // Project pages inside the learning-lab repository.
    public static let repositoryURL = URL(string: "https://github.com/13837678992/learning-lab")!
    public static let projectURL = URL(string: "https://github.com/13837678992/learning-lab/tree/master/instagram-downloader")!
    public static let readmeURL = URL(string: "https://github.com/13837678992/learning-lab/blob/master/instagram-downloader/README.md")!
    public static let changelogURL = URL(string: "https://github.com/13837678992/learning-lab/blob/master/instagram-downloader/CHANGELOG.md")!
    public static let releasesURL = URL(string: "https://github.com/13837678992/learning-lab/releases?q=instagram-downloader")!
    public static let galleryDLURL = URL(string: "https://github.com/mikf/gallery-dl")!

    public static var home: URL {
        FileManager.default.homeDirectoryForCurrentUser
    }

    public static var defaultSaveDirectory: URL {
        home.appendingPathComponent("Downloads/Instagram", isDirectory: true)
    }

    public static var supportDirectory: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? home.appendingPathComponent("Library/Application Support", isDirectory: true)
        return base.appendingPathComponent(appName, isDirectory: true)
    }

    public static var progressDirectory: URL {
        supportDirectory.appendingPathComponent("Progress", isDirectory: true)
    }

    public static var logsDirectory: URL {
        supportDirectory.appendingPathComponent("Logs", isDirectory: true)
    }

    public static var historyFileURL: URL {
        supportDirectory.appendingPathComponent("history.json")
    }

    public static func ensureSupportDirectories() throws {
        let fm = FileManager.default
        for url in [supportDirectory, progressDirectory, logsDirectory] {
            try fm.createDirectory(at: url, withIntermediateDirectories: true)
        }
    }

    public static func archiveURL(forSaveDirectory saveDirectory: URL, unifiedDirectory: Bool = false) -> URL {
        // Keep the original archive for nested mode so existing dedup data is
        // preserved; unified mode uses its own archive because a file that was
        // downloaded into a subfolder is not present in the root directory.
        let name = unifiedDirectory
            ? ".instagram-downloader-archive-unified.txt"
            : ".instagram-downloader-archive.txt"
        return saveDirectory.appendingPathComponent(name)
    }

    public static func displayPath(_ path: String) -> String {
        let expanded = (path as NSString).expandingTildeInPath
        let homePath = home.path
        if expanded == homePath { return "~" }
        if expanded.hasPrefix(homePath + "/") {
            return "~" + expanded.dropFirst(homePath.count)
        }
        return expanded
    }
}
