import Foundation
import Combine

public typealias ExecutorFactory = @Sendable (DownloadRequest) -> any DownloadExecuting

public struct DownloadManagerSummary: Equatable, Sendable {
    public var queued = 0
    public var running = 0
    public var paused = 0
    public var failed = 0
    public var completed = 0
    public var cancelled = 0
    public var images = 0
    public var videos = 0
    public var skipped = 0
}

/// Serial download queue. Only one gallery-dl process runs at a time, and all
/// state transitions happen on the main actor so SwiftUI updates are safe.
@MainActor
public final class DownloadManager: ObservableObject {
    @Published public private(set) var jobs: [DownloadJob] = []
    @Published public private(set) var queuePaused = false
    @Published public private(set) var pauseReason: String?
    @Published public private(set) var isRunning = false

    public var onJobTerminal: ((DownloadJob) -> Void)?
    public var onJobLog: ((UUID, String) -> Void)?

    private let executorFactory: ExecutorFactory
    private let logWriter: SanitizedLogWriter?
    private var worker: Task<Void, Never>?
    private var currentExecutor: (any DownloadExecuting)?
    private var currentJobID: UUID?

    public init(
        executorFactory: @escaping ExecutorFactory = { _ in GalleryDLExecutor() },
        logDirectory: URL? = AppPaths.logsDirectory
    ) {
        self.executorFactory = executorFactory
        self.logWriter = logDirectory.map { SanitizedLogWriter(directory: $0) }
    }

    deinit {
        worker?.cancel()
        currentExecutor?.cancel()
    }

    public var currentJob: DownloadJob? {
        guard let currentJobID else { return nil }
        return jobs.first { $0.id == currentJobID }
    }

    public var summary: DownloadManagerSummary {
        var summary = DownloadManagerSummary()
        for job in jobs {
            switch job.state {
            case .queued: summary.queued += 1
            case .running: summary.running += 1
            case .paused: summary.paused += 1
            case .failed: summary.failed += 1
            case .completed: summary.completed += 1
            case .cancelled: summary.cancelled += 1
            }
            summary.images += job.downloadedImages
            summary.videos += job.downloadedVideos
            summary.skipped += job.skippedFiles
        }
        return summary
    }

    @discardableResult
    public func enqueue(_ requests: [DownloadRequest]) -> [UUID] {
        let newJobs = requests.map { DownloadJob(request: $0) }
        jobs.append(contentsOf: newJobs)
        return newJobs.map(\.id)
    }

    @discardableResult
    public func enqueue(_ request: DownloadRequest) -> UUID {
        enqueue([request]).first ?? UUID()
    }

    /// Starts queued work unless the queue is paused. Safe to call repeatedly.
    public func startIfIdle() {
        guard worker == nil, !queuePaused else { return }
        guard jobs.contains(where: { $0.state == .queued }) else { return }
        launchWorker()
    }

    public func resumeQueue() {
        queuePaused = false
        pauseReason = nil
        for index in jobs.indices where jobs[index].state == .paused {
            jobs[index].state = .queued
            jobs[index].attempts = 0
            jobs[index].cancelRequested = false
            jobs[index].failureCategory = nil
            jobs[index].failureMessage = nil
            jobs[index].finishedAt = nil
            jobs[index].statusMessage = "已恢复，等待重试"
        }
        startIfIdle()
    }

    public func cancel(jobID: UUID) {
        guard let index = jobs.firstIndex(where: { $0.id == jobID }) else { return }
        switch jobs[index].state {
        case .queued:
            jobs[index].state = .cancelled
            jobs[index].finishedAt = Date()
            jobs[index].cancelRequested = false
            jobs[index].statusMessage = "已取消"
            notifyTerminal(jobID: jobID)
        case .running:
            guard !jobs[index].cancelRequested else { return }
            jobs[index].cancelRequested = true
            jobs[index].statusMessage = "正在取消…"
            if currentJobID == jobID {
                currentExecutor?.cancel()
            }
        case .paused, .failed:
            cancelPausedOrFailed(at: index)
        case .completed, .cancelled:
            break
        }
    }

    public func cancelAll() {
        for index in jobs.indices where jobs[index].state == .queued {
            jobs[index].state = .cancelled
            jobs[index].finishedAt = Date()
            jobs[index].statusMessage = "已取消"
            let id = jobs[index].id
            notifyTerminal(jobID: id)
        }
        if let currentJobID, let index = jobs.firstIndex(where: { $0.id == currentJobID }), jobs[index].state == .running {
            jobs[index].cancelRequested = true
            jobs[index].statusMessage = "正在取消…"
            currentExecutor?.cancel()
        }
        queuePaused = false
        pauseReason = nil
    }

    public func retry(jobID: UUID) {
        guard let index = jobs.firstIndex(where: { $0.id == jobID }) else { return }
        guard [.failed, .cancelled, .paused].contains(jobs[index].state) else { return }
        if jobs[index].state == .paused {
            queuePaused = false
            pauseReason = nil
        }
        jobs[index].state = .queued
        jobs[index].attempts = 0
        jobs[index].cancelRequested = false
        jobs[index].failureCategory = nil
        jobs[index].failureMessage = nil
        jobs[index].finishedAt = nil
        jobs[index].startedAt = nil
        jobs[index].statusMessage = "已重新加入队列"
        startIfIdle()
    }

    public func retryAllFailed() {
        for job in jobs where job.state == .failed || job.state == .cancelled {
            retry(jobID: job.id)
        }
        if jobs.contains(where: { $0.state == .paused }) {
            resumeQueue()
        }
    }

    public func remove(jobID: UUID) {
        guard let index = jobs.firstIndex(where: { $0.id == jobID }) else { return }
        guard jobs[index].state != .running else { return }
        jobs.remove(at: index)
    }

    public func clearFinished() {
        jobs.removeAll { $0.state == .completed || $0.state == .cancelled }
    }

    public func clearAll() {
        guard worker == nil else { return }
        jobs.removeAll()
        queuePaused = false
        pauseReason = nil
    }

    // MARK: - Worker

    private func launchWorker() {
        guard worker == nil else { return }
        isRunning = true
        worker = Task { [weak self] in
            await self?.runLoop()
        }
    }

    private func runLoop() async {
        while !Task.isCancelled {
            if queuePaused { break }
            guard let next = jobs.first(where: { $0.state == .queued }) else { break }
            await execute(jobID: next.id)
        }
        worker = nil
        isRunning = false
        // A job may have been queued while the worker was finishing.
        if !queuePaused, jobs.contains(where: { $0.state == .queued }) {
            startIfIdle()
        }
    }

    private func execute(jobID: UUID) async {
        guard let index = jobs.firstIndex(where: { $0.id == jobID }), jobs[index].state == .queued else {
            return
        }

        jobs[index].state = .running
        jobs[index].cancelRequested = false
        jobs[index].attempts += 1
        jobs[index].startedAt = jobs[index].startedAt ?? Date()
        jobs[index].finishedAt = nil
        jobs[index].failureCategory = nil
        jobs[index].failureMessage = nil
        jobs[index].statusMessage = jobs[index].attempts > 1
            ? "第 \(jobs[index].attempts) 次尝试…"
            : "正在连接 Instagram…"
        jobs[index].runBaseImages = jobs[index].downloadedImages
        jobs[index].runBaseVideos = jobs[index].downloadedVideos
        jobs[index].runBaseSkipped = jobs[index].skippedFiles

        let request = jobs[index].request
        let executor = executorFactory(request)
        currentExecutor = executor
        currentJobID = jobID

        let result = await executor.run(request) { [weak self] event in
            Task { @MainActor in
                self?.apply(event, jobID: jobID)
            }
        }

        currentExecutor = nil
        currentJobID = nil
        guard let currentIndex = jobs.firstIndex(where: { $0.id == jobID }) else { return }

        switch result {
        case .success(let snapshot):
            apply(snapshot, to: currentIndex)
            jobs[currentIndex].state = .completed
            jobs[currentIndex].cancelRequested = false
            jobs[currentIndex].finishedAt = Date()
            jobs[currentIndex].statusMessage = completionMessage(for: jobs[currentIndex])
            notifyTerminal(jobID: jobID)

        case .cancelled(let snapshot):
            apply(snapshot, to: currentIndex)
            jobs[currentIndex].state = .cancelled
            jobs[currentIndex].cancelRequested = false
            jobs[currentIndex].finishedAt = Date()
            jobs[currentIndex].statusMessage = "已取消"
            notifyTerminal(jobID: jobID)

        case .failed(let failure, let snapshot):
            apply(snapshot, to: currentIndex)
            jobs[currentIndex].cancelRequested = false
            if failure.pausesQueue {
                jobs[currentIndex].state = .paused
                jobs[currentIndex].failureCategory = failure.category
                jobs[currentIndex].failureMessage = failure.message
                jobs[currentIndex].statusMessage = nil
                jobs[currentIndex].finishedAt = Date()
                queuePaused = true
                pauseReason = failure.message
                notifyTerminal(jobID: jobID)
                return
            }

            let canRetry = failure.retryable
                && jobs[currentIndex].attempts <= max(0, request.options.autoRetryCount)
            if canRetry {
                jobs[currentIndex].state = .queued
                jobs[currentIndex].failureCategory = nil
                jobs[currentIndex].failureMessage = nil
                jobs[currentIndex].statusMessage = "自动重试 \(jobs[currentIndex].attempts)/\(max(1, request.options.autoRetryCount))：\(failure.category.displayName)"
                jobs[currentIndex].finishedAt = nil
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                return
            }

            jobs[currentIndex].state = .failed
            jobs[currentIndex].failureCategory = failure.category
            jobs[currentIndex].failureMessage = failure.message
            jobs[currentIndex].statusMessage = nil
            jobs[currentIndex].finishedAt = Date()
            notifyTerminal(jobID: jobID)
        }
    }

    private func apply(_ event: DownloadEvent, jobID: UUID) {
        guard let index = jobs.firstIndex(where: { $0.id == jobID }) else { return }
        guard jobs[index].state == .running else { return }
        switch event {
        case .started:
            jobs[index].statusMessage = "正在连接 Instagram…"
        case .progress(let snapshot):
            apply(snapshot, to: index)
        case .log(let line):
            let sanitized = LogSanitizer.sanitize(line)
            guard !sanitized.isEmpty else { return }
            logWriter?.write(jobID: jobID, line: sanitized)
            onJobLog?(jobID, sanitized)
        }
    }

    private func apply(_ snapshot: ProgressSnapshot, to index: Int) {
        var job = jobs[index]
        job.downloadedImages = job.runBaseImages + snapshot.completedImages
        job.downloadedVideos = job.runBaseVideos + snapshot.completedVideos
        job.skippedFiles = job.runBaseSkipped + snapshot.skippedFiles
        job.plannedFiles = snapshot.plannedFiles
        if let file = snapshot.currentFile, !file.isEmpty {
            job.currentFile = file
        }
        if let username = snapshot.resolvedUsername, !username.isEmpty {
            job.resolvedUsername = username
        }
        for directory in snapshot.relativeDirectories where !job.outputDirectories.contains(directory) {
            job.outputDirectories.append(directory)
        }
        jobs[index] = job
    }

    private func completionMessage(for job: DownloadJob) -> String {
        if job.downloadedImages + job.downloadedVideos == 0, job.skippedFiles > 0 {
            return "已跳过：文件已存在"
        }
        var parts: [String] = []
        if job.downloadedImages > 0 { parts.append("图片 \(job.downloadedImages) 张") }
        if job.downloadedVideos > 0 { parts.append("视频 \(job.downloadedVideos) 个") }
        if job.skippedFiles > 0 { parts.append("跳过 \(job.skippedFiles) 个") }
        return parts.isEmpty ? "完成" : "完成 · " + parts.joined(separator: " · ")
    }

    private func cancelPausedOrFailed(at index: Int) {
        jobs[index].state = .cancelled
        jobs[index].cancelRequested = false
        jobs[index].finishedAt = Date()
        jobs[index].statusMessage = "已取消"
        if jobs[index].failureCategory?.pausesQueue == true {
            queuePaused = false
            pauseReason = nil
        }
        notifyTerminal(jobID: jobs[index].id)
    }

    private func notifyTerminal(jobID: UUID) {
        guard let job = jobs.first(where: { $0.id == jobID }) else { return }
        onJobTerminal?(job)
    }
}

/// Sanitized, append-only log. Credentials and signed URLs are removed before
/// anything is written to disk.
public final class SanitizedLogWriter: @unchecked Sendable {
    private let lock = NSLock()
    private let directory: URL
    private let fileManager = FileManager.default

    public init(directory: URL) {
        self.directory = directory
    }

    public func write(jobID: UUID, line: String, date: Date = Date()) {
        let sanitized = LogSanitizer.sanitize(line)
        guard !sanitized.isEmpty else { return }
        lock.lock()
        defer { lock.unlock() }
        do {
            try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd"
            let dayURL = directory.appendingPathComponent("download-\(formatter.string(from: date)).log")
            formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
            let timestamp = formatter.string(from: date)
            let record = "[\(timestamp)] [\(jobID.uuidString.prefix(8))] \(sanitized)\n"
            if let data = record.data(using: .utf8) {
                if fileManager.fileExists(atPath: dayURL.path),
                   let handle = try? FileHandle(forWritingTo: dayURL) {
                    defer { try? handle.close() }
                    _ = try handle.seekToEnd()
                    try handle.write(contentsOf: data)
                } else {
                    try data.write(to: dayURL, options: .atomic)
                }
            }
        } catch {
            // Logging is best-effort.
        }
    }
}
