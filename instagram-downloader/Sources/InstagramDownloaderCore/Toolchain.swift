import Foundation
import Combine

public struct ToolchainSnapshot: Equatable, Sendable {
    public var galleryDL: String?
    public var galleryDLVersion: String?
    public var brew: String?
    public var brewVersion: String?
    public var ytDlp: String?
    public var ytDlpVersion: String?

    public init(
        galleryDL: String? = nil,
        galleryDLVersion: String? = nil,
        brew: String? = nil,
        brewVersion: String? = nil,
        ytDlp: String? = nil,
        ytDlpVersion: String? = nil
    ) {
        self.galleryDL = galleryDL
        self.galleryDLVersion = galleryDLVersion
        self.brew = brew
        self.brewVersion = brewVersion
        self.ytDlp = ytDlp
        self.ytDlpVersion = ytDlpVersion
    }

    public var hasGalleryDL: Bool { galleryDL != nil }
    public var hasBrew: Bool { brew != nil }
}

public enum ToolLocator {
    public static func locateGalleryDL(customPath: String? = nil, fileManager: FileManager = .default) -> URL? {
        if let customPath, !customPath.trimmingCharacters(in: .whitespaces).isEmpty {
            let expanded = (customPath as NSString).expandingTildeInPath
            if isExecutable(expanded, fileManager: fileManager) {
                return URL(fileURLWithPath: expanded)
            }
        }
        let home = fileManager.homeDirectoryForCurrentUser.path
        let candidates = [
            "/opt/homebrew/bin/gallery-dl",
            "/opt/homebrew/opt/gallery-dl/bin/gallery-dl",
            "/usr/local/bin/gallery-dl",
            "\(home)/.local/bin/gallery-dl",
            "/usr/bin/gallery-dl"
        ]
        for candidate in candidates where isExecutable(candidate, fileManager: fileManager) {
            return URL(fileURLWithPath: candidate)
        }
        // Homebrew Cellar fallback, newest version first.
        let cellar = URL(fileURLWithPath: "/opt/homebrew/Cellar/gallery-dl", isDirectory: true)
        if let versions = try? fileManager.contentsOfDirectory(
            at: cellar,
            includingPropertiesForKeys: nil,
            options: [.skipsHiddenFiles]
        ) {
            for directory in versions.sorted(by: {
                $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedDescending
            }) {
                let candidate = directory.appendingPathComponent("bin/gallery-dl").path
                if isExecutable(candidate, fileManager: fileManager) {
                    return URL(fileURLWithPath: candidate)
                }
            }
        }
        return nil
    }

    public static func locateBrew(fileManager: FileManager = .default) -> URL? {
        for candidate in ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"] where isExecutable(candidate, fileManager: fileManager) {
            return URL(fileURLWithPath: candidate)
        }
        return nil
    }

    public static func locateYtDlp(fileManager: FileManager = .default) -> URL? {
        let home = fileManager.homeDirectoryForCurrentUser.path
        for candidate in [
            "/opt/homebrew/bin/yt-dlp",
            "/usr/local/bin/yt-dlp",
            "\(home)/.local/bin/yt-dlp"
        ] where isExecutable(candidate, fileManager: fileManager) {
            return URL(fileURLWithPath: candidate)
        }
        return nil
    }

    public static func toolEnvironment(executablePath: String) -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let directory = URL(fileURLWithPath: executablePath).deletingLastPathComponent().path
        var parts = [directory, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        if let existing = env["PATH"] {
            for part in existing.split(separator: ":") where !parts.contains(String(part)) {
                parts.append(String(part))
            }
        }
        env["PATH"] = parts.joined(separator: ":")
        env["HOME"] = FileManager.default.homeDirectoryForCurrentUser.path
        env["HOMEBREW_NO_ENV_HINTS"] = "1"
        env["NO_COLOR"] = "1"
        env["LC_ALL"] = "en_US.UTF-8"
        env["LANG"] = "en_US.UTF-8"
        return env
    }

    private static func isExecutable(_ path: String, fileManager: FileManager) -> Bool {
        var isDir: ObjCBool = false
        return fileManager.fileExists(atPath: path, isDirectory: &isDir)
            && !isDir.boolValue
            && fileManager.isExecutableFile(atPath: path)
    }
}

public enum ToolRunner {
    public static func capture(
        executable: URL,
        arguments: [String],
        timeout: TimeInterval = 20
    ) async -> (exitCode: Int32, output: String) {
        let runner = ProcessRunner()
        let box = LockedLines()
        let task = Task<Int32, Error> {
            try await runner.run(
                executableURL: executable,
                arguments: arguments,
                environment: ToolLocator.toolEnvironment(executablePath: executable.path),
                onStdoutLine: { box.append($0) },
                onStderrLine: { box.append($0) }
            )
        }
        let watchdog = Task {
            try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
            task.cancel()
        }
        defer { watchdog.cancel() }
        do {
            let code = try await task.value
            return (code, box.text)
        } catch {
            return (-1, box.text + "\n" + error.localizedDescription)
        }
    }
}

private final class LockedLines: @unchecked Sendable {
    private let lock = NSLock()
    private var lines: [String] = []

    func append(_ line: String) {
        lock.lock()
        lines.append(line)
        if lines.count > 400 { lines.removeFirst(lines.count - 400) }
        lock.unlock()
    }

    var text: String {
        lock.lock(); defer { lock.unlock() }
        return lines.joined(separator: "\n")
    }
}

@MainActor
public final class DependencyChecker: ObservableObject {
    @Published public private(set) var snapshot = ToolchainSnapshot()
    @Published public private(set) var isChecking = false

    public init() {}

    public func refresh(customGalleryDLPath: String? = nil) async {
        isChecking = true
        defer { isChecking = false }

        let galleryDL = ToolLocator.locateGalleryDL(customPath: customGalleryDLPath)
        let brew = ToolLocator.locateBrew()
        let ytDlp = ToolLocator.locateYtDlp()

        async let galleryVersion: String? = {
            guard let galleryDL else { return nil }
            let result = await ToolRunner.capture(executable: galleryDL, arguments: ["--version"], timeout: 15)
            return Self.firstLine(result.output)
        }()
        async let brewVersion: String? = {
            guard let brew else { return nil }
            let result = await ToolRunner.capture(executable: brew, arguments: ["--version"], timeout: 15)
            return Self.firstLine(result.output)
        }()
        async let ytVersion: String? = {
            guard let ytDlp else { return nil }
            let result = await ToolRunner.capture(executable: ytDlp, arguments: ["--version"], timeout: 15)
            return Self.firstLine(result.output)
        }()

        let versions = await (galleryVersion, brewVersion, ytVersion)
        snapshot = ToolchainSnapshot(
            galleryDL: galleryDL?.path,
            galleryDLVersion: versions.0,
            brew: brew?.path,
            brewVersion: versions.1,
            ytDlp: ytDlp?.path,
            ytDlpVersion: versions.2
        )
    }

    nonisolated private static func firstLine(_ text: String) -> String? {
        text.components(separatedBy: .newlines)
            .map { LogSanitizer.sanitize($0) }
            .first { !$0.isEmpty }
    }
}

@MainActor
public final class ToolManager: ObservableObject {
    public enum Activity: Equatable, Sendable {
        case idle
        case checking
        case installing
        case updating
        case refreshing

        public var displayName: String {
            switch self {
            case .idle: return ""
            case .checking: return "正在检查更新…"
            case .installing: return "正在安装 gallery-dl…"
            case .updating: return "正在更新 gallery-dl…"
            case .refreshing: return "正在刷新版本…"
            }
        }
    }

    @Published public private(set) var activity: Activity = .idle
    @Published public private(set) var logLines: [String] = []
    @Published public private(set) var resultMessage: String?
    @Published public private(set) var isBusy = false
    @Published public private(set) var snapshot = ToolchainSnapshot()

    public var onToolchainChanged: (() -> Void)?

    private let runner = ProcessRunner()

    public init() {}

    public func updateSnapshot(_ snapshot: ToolchainSnapshot) {
        self.snapshot = snapshot
    }

    public func cancelCurrentOperation() {
        guard isBusy else { return }
        runner.cancel()
    }

    public func checkForUpdates(customGalleryDLPath: String? = nil) async {
        guard !isBusy else { return }
        guard let tool = ToolLocator.locateGalleryDL(customPath: customGalleryDLPath) else {
            resultMessage = "未找到 gallery-dl，无法检查更新。"
            return
        }
        begin(.checking)
        append("运行 \(tool.path) --update-check")
        let result = await ToolRunner.capture(executable: tool, arguments: ["--update-check"], timeout: 60)
        for line in result.output.components(separatedBy: .newlines) {
            append(line)
        }
        if result.exitCode == 0 {
            let cleaned = LogSanitizer.sanitizedLines(result.output, limit: 4).joined(separator: " ")
            resultMessage = cleaned.isEmpty ? "已是最新版本。" : cleaned
        } else {
            resultMessage = "检查更新失败（退出码 \(result.exitCode)）。可稍后重试。"
        }
        finish()
        onToolchainChanged?()
    }

    public func installGalleryDL(customGalleryDLPath: String? = nil) async {
        guard !isBusy else { return }
        if ToolLocator.locateGalleryDL(customPath: customGalleryDLPath) != nil {
            resultMessage = "gallery-dl 已安装，无需重复安装。"
            return
        }
        guard let brew = ToolLocator.locateBrew() else {
            resultMessage = "未找到 Homebrew。请先访问 https://brew.sh 安装 Homebrew，再运行 brew install gallery-dl。"
            return
        }
        await runBrew(brew: brew, arguments: ["install", "gallery-dl"], activity: .installing)
    }

    public func updateGalleryDL() async {
        guard !isBusy else { return }
        guard let brew = ToolLocator.locateBrew() else {
            resultMessage = "未找到 Homebrew。请先安装 Homebrew 后再更新 gallery-dl。"
            return
        }
        await runBrew(brew: brew, arguments: ["upgrade", "gallery-dl"], activity: .updating)
    }

    private func runBrew(brew: URL, arguments: [String], activity: Activity) async {
        begin(activity)
        append("运行 brew \(arguments.joined(separator: " "))")
        var exitCode: Int32 = -1
        do {
            exitCode = try await runner.run(
                executableURL: brew,
                arguments: arguments,
                environment: ToolLocator.toolEnvironment(executablePath: brew.path),
                onStdoutLine: { [weak self] line in
                    Task { @MainActor in self?.append(line) }
                },
                onStderrLine: { [weak self] line in
                    Task { @MainActor in self?.append(line) }
                }
            )
        } catch {
            append("错误：\(LogSanitizer.sanitize(error.localizedDescription))")
        }
        if exitCode == 0 {
            resultMessage = activity == .installing ? "gallery-dl 安装完成。" : "gallery-dl 已更新。"
        } else if exitCode == 130 || exitCode == 15 {
            resultMessage = "操作已取消。"
        } else {
            resultMessage = "操作失败（退出码 \(exitCode)）。请查看日志。"
        }
        finish()
        onToolchainChanged?()
    }

    private func begin(_ activity: Activity) {
        self.activity = activity
        isBusy = true
        logLines = []
        resultMessage = nil
    }

    private func finish() {
        activity = .idle
        isBusy = false
    }

    private func append(_ raw: String) {
        let sanitized = LogSanitizer.sanitize(raw)
        guard !sanitized.isEmpty else { return }
        logLines.append(sanitized)
        if logLines.count > 300 { logLines.removeFirst(logLines.count - 300) }
    }
}
