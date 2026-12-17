import Foundation
import Combine

public struct HistoryEntry: Codable, Identifiable, Equatable, Sendable {
    public let id: UUID
    public let jobID: UUID
    public let date: Date
    public let title: String
    public let sourceURL: String
    public let kind: DownloadKind
    public let state: JobState
    public let images: Int
    public let videos: Int
    public let skipped: Int
    public let message: String?
    public let failureCategory: FailureCategory?
    public let request: DownloadRequest

    public init(
        id: UUID = UUID(),
        jobID: UUID,
        date: Date,
        title: String,
        sourceURL: String,
        kind: DownloadKind,
        state: JobState,
        images: Int,
        videos: Int,
        skipped: Int,
        message: String?,
        failureCategory: FailureCategory?,
        request: DownloadRequest
    ) {
        self.id = id
        self.jobID = jobID
        self.date = date
        self.title = title
        self.sourceURL = sourceURL
        self.kind = kind
        self.state = state
        self.images = images
        self.videos = videos
        self.skipped = skipped
        self.message = message
        self.failureCategory = failureCategory
        self.request = request
    }

    public var totalFiles: Int { images + videos }
    public var isFailure: Bool {
        state == .failed || state == .paused || state == .cancelled
    }
}

@MainActor
public final class HistoryStore: ObservableObject {
    @Published public private(set) var entries: [HistoryEntry] = []

    private let fileURL: URL
    private let fileManager: FileManager
    private let maxEntries = 300

    public init(fileURL: URL = AppPaths.historyFileURL, fileManager: FileManager = .default) {
        self.fileURL = fileURL
        self.fileManager = fileManager
        load()
    }

    public func record(job: DownloadJob, date: Date = Date()) {
        let entry = HistoryEntry(
            jobID: job.id,
            date: date,
            title: job.title,
            sourceURL: job.request.sourceURL,
            kind: job.request.kind,
            state: job.state,
            images: job.downloadedImages,
            videos: job.downloadedVideos,
            skipped: job.skippedFiles,
            message: job.failureMessage ?? job.statusMessage,
            failureCategory: job.failureCategory,
            request: job.request
        )
        if let index = entries.firstIndex(where: { $0.jobID == job.id }) {
            entries[index] = entry
        } else {
            entries.insert(entry, at: 0)
        }
        entries.sort { $0.date > $1.date }
        if entries.count > maxEntries {
            entries.removeLast(entries.count - maxEntries)
        }
        save()
    }

    public func remove(_ entry: HistoryEntry) {
        entries.removeAll { $0.id == entry.id }
        save()
    }

    public func clear() {
        entries.removeAll()
        save()
    }

    private func load() {
        guard let data = try? Data(contentsOf: fileURL),
              let decoded = try? JSONDecoder().decode([HistoryEntry].self, from: data) else {
            return
        }
        entries = decoded.sorted { $0.date > $1.date }
    }

    /// Replaces in-memory entries (used by tests to simulate pre-existing
    /// history without touching the user's real history file).
    public func replaceAll(_ newEntries: [HistoryEntry]) {
        entries = newEntries.sorted { $0.date > $1.date }
        save()
    }

    private func save() {
        do {
            try fileManager.createDirectory(
                at: fileURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(entries)
            try data.write(to: fileURL, options: .atomic)
        } catch {
            // History persistence is best-effort and must never block downloads.
        }
    }
}
