import Foundation
import Darwin

public enum ProcessRunnerError: Error, LocalizedError {
    case alreadyRunning
    case launchFailed(String)

    public var errorDescription: String? {
        switch self {
        case .alreadyRunning: return "已有进程在运行"
        case .launchFailed(let message): return "无法启动进程：\(message)"
        }
    }
}

/// Runs a child process with an argv array, streams line-oriented stdout and
/// stderr, and never invokes a shell.
public final class ProcessRunner: @unchecked Sendable {
    private let lock = NSLock()
    private var process: Process?
    private var cancelledFlag = false

    public init() {}

    public var isRunning: Bool {
        lock.lock()
        defer { lock.unlock() }
        return process?.isRunning ?? false
    }

    public func run(
        executableURL: URL,
        arguments: [String],
        environment: [String: String]? = nil,
        currentDirectoryURL: URL? = nil,
        onStdoutLine: @escaping @Sendable (String) -> Void = { _ in },
        onStderrLine: @escaping @Sendable (String) -> Void = { _ in }
    ) async throws -> Int32 {
        let child = Process()
        child.executableURL = executableURL
        child.arguments = arguments
        if let environment { child.environment = environment }
        if let currentDirectoryURL { child.currentDirectoryURL = currentDirectoryURL }
        let pendingCancel = try beginRun(child)

        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        child.standardOutput = stdoutPipe
        child.standardError = stderrPipe
        child.standardInput = FileHandle.nullDevice

        let stdoutTask = Task.detached(priority: .utility) {
            do {
                for try await rawLine in stdoutPipe.fileHandleForReading.bytes.lines {
                    for line in rawLine.split(separator: "\r", omittingEmptySubsequences: false) {
                        onStdoutLine(String(line))
                    }
                }
            } catch {
                // EOF / pipe closed.
            }
        }
        let stderrTask = Task.detached(priority: .utility) {
            do {
                for try await rawLine in stderrPipe.fileHandleForReading.bytes.lines {
                    for line in rawLine.split(separator: "\r", omittingEmptySubsequences: false) {
                        onStderrLine(String(line))
                    }
                }
            } catch {
                // EOF / pipe closed.
            }
        }

        defer { endRun() }

        return try await withTaskCancellationHandler(operation: {
            try await withCheckedThrowingContinuation { continuation in
                child.terminationHandler = { finished in
                    Task {
                        _ = await stdoutTask.value
                        _ = await stderrTask.value
                        continuation.resume(returning: finished.terminationStatus)
                    }
                }
                do {
                    try child.run()
                } catch {
                    try? stdoutPipe.fileHandleForWriting.close()
                    try? stderrPipe.fileHandleForWriting.close()
                    continuation.resume(throwing: ProcessRunnerError.launchFailed(error.localizedDescription))
                    return
                }
                if pendingCancel || isCancelRequested {
                    child.interrupt()
                }
            }
        }, onCancel: {
            self.cancel()
        })
    }

    private func beginRun(_ child: Process) throws -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard process == nil || process?.isRunning == false else {
            throw ProcessRunnerError.alreadyRunning
        }
        process = child
        return cancelledFlag
    }

    private func endRun() {
        lock.lock()
        process = nil
        cancelledFlag = false
        lock.unlock()
    }

    private var isCancelRequested: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelledFlag
    }

    /// Sends SIGINT, then escalates to SIGTERM and SIGKILL if the child ignores it.
    public func cancel() {
        lock.lock()
        cancelledFlag = true
        let child = process
        lock.unlock()
        guard let child, child.isRunning else { return }

        child.interrupt()
        let pid = child.processIdentifier
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 2.0) { [weak self] in
            guard let self else { return }
            self.lock.lock()
            let stillRunning = self.process === child && child.isRunning
            self.lock.unlock()
            if stillRunning {
                child.terminate()
            }
        }
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 4.0) {
            if child.isRunning {
                kill(pid, SIGKILL)
            }
        }
    }
}
