import Foundation

public enum DownloadEvent: Sendable, Equatable {
    case started
    case progress(ProgressSnapshot)
    case log(String)
}

public enum DownloadExecutionResult: Sendable, Equatable {
    case success(ProgressSnapshot)
    case cancelled(ProgressSnapshot)
    case failed(DownloadFailure, ProgressSnapshot)
}

public protocol DownloadExecuting: AnyObject, Sendable {
    func run(
        _ request: DownloadRequest,
        onEvent: @escaping @Sendable (DownloadEvent) -> Void
    ) async -> DownloadExecutionResult
    func cancel()
}

public final class GalleryDLExecutor: DownloadExecuting, @unchecked Sendable {
    private let runner: ProcessRunner
    private let progressDirectory: URL
    private let lock = NSLock()
    private var cancelled = false

    public init(progressDirectory: URL = AppPaths.progressDirectory, runner: ProcessRunner = ProcessRunner()) {
        self.progressDirectory = progressDirectory
        self.runner = runner
    }

    public func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
        runner.cancel()
    }

    private var isCancelRequested: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    public func run(
        _ request: DownloadRequest,
        onEvent: @escaping @Sendable (DownloadEvent) -> Void
    ) async -> DownloadExecutionResult {
        let empty = ProgressSnapshot()
        let fm = FileManager.default

        do {
            try fm.createDirectory(at: request.options.saveDirectoryURL, withIntermediateDirectories: true)
            try fm.createDirectory(at: progressDirectory, withIntermediateDirectories: true)
        } catch {
            let failure = DownloadFailure(
                category: .fileAccess,
                message: "无法创建保存目录或进度目录。请检查文件夹权限，或在“系统设置 → 隐私与安全性”中允许本应用访问下载文件夹。"
            )
            return .failed(failure, empty)
        }

        if isCancelRequested || Task.isCancelled {
            return .cancelled(empty)
        }

        let progressPath = progressDirectory
            .appendingPathComponent("\(request.id.uuidString).log")
            .path
        try? fm.removeItem(atPath: progressPath)

        let command: GalleryDLCommand
        do {
            command = try GalleryDLCommandBuilder.make(request: request, progressFilePath: progressPath)
        } catch CommandBuilderError.invalidExecutable {
            let failure = DownloadFailure(
                category: .toolMissing,
                message: "未找到 gallery-dl。请在“依赖与更新”中安装，或运行 brew install gallery-dl。"
            )
            return .failed(failure, empty)
        } catch {
            let failure = DownloadFailure(
                category: .unknown,
                message: error.localizedDescription,
                retryable: false,
                pausesQueue: false
            )
            return .failed(failure, empty)
        }

        onEvent(.started)
        onEvent(.log("开始下载 · \(command.summary)"))

        let unified = request.options.unifiedDirectory
        let state = ExecutorState(saveDirectory: request.options.saveDirectoryURL.path)
        let monitor = Task.detached(priority: .utility) {
            var last = ProgressSnapshot()
            while !Task.isCancelled {
                let records = ProgressFileParser.read(path: progressPath)
                let snapshot = ProgressFileParser.snapshot(
                    records: records,
                    skippedFiles: state.skippedFiles,
                    unifiedDirectory: unified
                )
                if snapshot != last {
                    last = snapshot
                    onEvent(.progress(snapshot))
                }
                do {
                    try await Task.sleep(nanoseconds: 250_000_000)
                } catch {
                    break
                }
            }
        }

        let environment = Self.processEnvironment(galleryDLPath: command.executableURL.path)
        let exitCode: Int32
        var launchError: String?
        do {
            exitCode = try await runner.run(
                executableURL: command.executableURL,
                arguments: command.arguments,
                environment: environment,
                currentDirectoryURL: progressDirectory,
                onStdoutLine: { line in state.recordStdout(line) },
                onStderrLine: { line in
                    state.recordStderr(line)
                    let sanitized = LogSanitizer.sanitize(line)
                    let lower = line.lowercased()
                    if !sanitized.isEmpty,
                       lower.contains("error") || lower.contains("warning") || lower.contains("failed") {
                        onEvent(.log(sanitized))
                    }
                }
            )
        } catch {
            exitCode = -1
            launchError = error.localizedDescription
        }
        monitor.cancel()
        _ = await monitor.value

        let records = ProgressFileParser.read(path: progressPath)
        var snapshot = ProgressFileParser.snapshot(
            records: records,
            skippedFiles: state.skippedFiles,
            unifiedDirectory: unified
        )
        if snapshot.completedRecords == 0 {
            snapshot.completedImages = state.fallbackImages
            snapshot.completedVideos = state.fallbackVideos
        }
        if !unified {
            for directory in state.fallbackDirectories where !snapshot.relativeDirectories.contains(directory) {
                snapshot.relativeDirectories.append(directory)
            }
        }
        if snapshot.currentFile == nil {
            snapshot.currentFile = state.lastFilename
        }
        onEvent(.progress(snapshot))

        if isCancelRequested || Task.isCancelled {
            return .cancelled(snapshot)
        }

        if let launchError {
            let failure = DownloadFailure(
                category: .unknown,
                message: "无法启动 gallery-dl：\(LogSanitizer.sanitize(launchError))",
                retryable: true,
                pausesQueue: false
            )
            return .failed(failure, snapshot)
        }

        if let failure = ErrorClassifier.classify(ErrorClassifier.Context(
            exitCode: exitCode,
            stderr: state.rawStderr,
            stdout: "",
            images: snapshot.completedImages,
            videos: snapshot.completedVideos,
            skipped: snapshot.skippedFiles,
            isProfile: request.kind == .profile,
            videosEnabled: request.options.downloadVideos
        )) {
            return .failed(failure, snapshot)
        }

        return .success(snapshot)
    }

    private static func processEnvironment(galleryDLPath: String) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let toolDirectory = URL(fileURLWithPath: galleryDLPath).deletingLastPathComponent().path
        var pathComponents: [String] = [toolDirectory]
        for candidate in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"] {
            if !pathComponents.contains(candidate) { pathComponents.append(candidate) }
        }
        if let existing = env["PATH"] {
            for component in existing.split(separator: ":") where !pathComponents.contains(String(component)) {
                pathComponents.append(String(component))
            }
        }
        env["PATH"] = pathComponents.joined(separator: ":")
        env["HOME"] = FileManager.default.homeDirectoryForCurrentUser.path
        env["PYTHONUNBUFFERED"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        env["NO_COLOR"] = "1"
        env["LC_ALL"] = "en_US.UTF-8"
        env["LANG"] = "en_US.UTF-8"
        return env
    }
}

private final class ExecutorState: @unchecked Sendable {
    private let lock = NSLock()
    private let saveDirectory: String

    private var _skippedFiles = 0
    private var _fallbackImages = 0
    private var _fallbackVideos = 0
    private var _fallbackDirectories: [String] = []
    private var _lastFilename: String?
    private var _rawStderr: [String] = []

    init(saveDirectory: String) {
        self.saveDirectory = saveDirectory
    }

    var skippedFiles: Int {
        lock.lock(); defer { lock.unlock() }
        return _skippedFiles
    }

    var fallbackImages: Int {
        lock.lock(); defer { lock.unlock() }
        return _fallbackImages
    }

    var fallbackVideos: Int {
        lock.lock(); defer { lock.unlock() }
        return _fallbackVideos
    }

    var fallbackDirectories: [String] {
        lock.lock(); defer { lock.unlock() }
        return _fallbackDirectories
    }

    var lastFilename: String? {
        lock.lock(); defer { lock.unlock() }
        return _lastFilename
    }

    var rawStderr: String {
        lock.lock(); defer { lock.unlock() }
        return _rawStderr.joined(separator: "\n")
    }

    func recordStdout(_ line: String) {
        lock.lock(); defer { lock.unlock() }
        if OutputLineParser.isSkipLine(line) {
            _skippedFiles += 1
            registerPath(line.dropFirst(2).trimmingCharacters(in: .whitespaces), completed: false)
            return
        }
        if let path = OutputLineParser.successPath(from: line) {
            registerPath(path, completed: true)
        }
    }

    func recordStderr(_ line: String) {
        lock.lock(); defer { lock.unlock() }
        if _rawStderr.count > 200 { _rawStderr.removeFirst(_rawStderr.count - 200) }
        _rawStderr.append(line)
    }

    private func registerPath(_ path: String, completed: Bool) {
        let url = URL(fileURLWithPath: path)
        _lastFilename = url.lastPathComponent
        guard completed else { return }
        switch DownloadJob.mediaKind(forFilename: url.lastPathComponent) {
        case .image: _fallbackImages += 1
        case .video: _fallbackVideos += 1
        case .other: break
        }
        let directory = url.deletingLastPathComponent().path
        if directory == saveDirectory { return }
        guard directory.hasPrefix(saveDirectory + "/") else { return }
        let relative = String(directory.dropFirst(saveDirectory.count + 1))
        if !_fallbackDirectories.contains(relative) {
            _fallbackDirectories.append(relative)
        }
    }
}
