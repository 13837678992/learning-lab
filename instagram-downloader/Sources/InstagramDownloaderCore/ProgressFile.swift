import Foundation

public struct ProgressRecord: Equatable, Sendable {
    public enum Event: String, Sendable {
        case prepare = "P"
        case completed = "A"
    }

    public let event: Event
    public let username: String
    public let postID: String
    public let number: Int?
    public let count: Int?
    public let filename: String

    public var relativeDirectory: String? {
        guard !username.isEmpty, !postID.isEmpty else { return nil }
        return "\(DirectorySecurity.safeSegment(username))/\(DirectorySecurity.safeSegment(postID))"
    }
}

public struct ProgressSnapshot: Equatable, Sendable {
    public var completedImages: Int = 0
    public var completedVideos: Int = 0
    public var skippedFiles: Int = 0
    public var plannedFiles: Int = 0
    public var currentFile: String?
    public var resolvedUsername: String?
    public var relativeDirectories: [String] = []
    public var completedRecords: Int = 0

    public init() {}

    public var completedFiles: Int { completedImages + completedVideos }
}

public enum ProgressFileParser {
    public static func parse(_ contents: String) -> [ProgressRecord] {
        var records: [ProgressRecord] = []
        for rawLine in contents.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !line.isEmpty else { continue }
            let parts = line.split(separator: "|", maxSplits: 5, omittingEmptySubsequences: false).map(String.init)
            guard parts.count == 6,
                  let event = ProgressRecord.Event(rawValue: parts[0]) else {
                continue
            }
            records.append(ProgressRecord(
                event: event,
                username: parts[1],
                postID: parts[2],
                number: Int(parts[3]),
                count: Int(parts[4]),
                filename: parts[5]
            ))
        }
        return records
    }

    public static func read(path: String) -> [ProgressRecord] {
        guard let contents = try? String(contentsOfFile: path, encoding: .utf8) else {
            return []
        }
        return parse(contents)
    }

    public static func snapshot(
        records: [ProgressRecord],
        skippedFiles: Int,
        unifiedDirectory: Bool = false
    ) -> ProgressSnapshot {
        var snapshot = ProgressSnapshot()
        snapshot.skippedFiles = skippedFiles
        var directories: [String] = []
        for record in records {
            if !unifiedDirectory,
               let directory = record.relativeDirectory,
               !directories.contains(directory) {
                directories.append(directory)
            }
            if !record.filename.isEmpty {
                snapshot.currentFile = record.filename
            }
            if !record.username.isEmpty {
                snapshot.resolvedUsername = record.username
            }
            if let count = record.count { snapshot.plannedFiles = max(snapshot.plannedFiles, count) }
            guard record.event == .completed else { continue }
            snapshot.completedRecords += 1
            switch DownloadJob.mediaKind(forFilename: record.filename) {
            case .image: snapshot.completedImages += 1
            case .video: snapshot.completedVideos += 1
            case .other: break
            }
        }
        snapshot.relativeDirectories = directories
        return snapshot
    }
}

/// A tiny reader used for parsing the fallback success lines that gallery-dl
/// prints on stdout. Only paths are inspected; URLs never leave the process.
public enum OutputLineParser {
    public static func isSkipLine(_ line: String) -> Bool {
        line.hasPrefix("# ") || line == "#"
    }

    public static func successPath(from line: String) -> String? {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("/") else { return nil }
        return trimmed
    }
}
