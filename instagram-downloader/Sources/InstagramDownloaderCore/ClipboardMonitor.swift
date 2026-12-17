import Foundation
import AppKit

/// Abstraction over the system pasteboard so the monitor can be tested
/// without touching the user's real clipboard.
@MainActor
public protocol ClipboardReading: AnyObject {
    var changeCount: Int { get }
    func readString() -> String?
}

@MainActor
public final class SystemClipboard: ClipboardReading {
    private let pasteboard: NSPasteboard

    public init(pasteboard: NSPasteboard = .general) {
        self.pasteboard = pasteboard
    }

    public var changeCount: Int {
        pasteboard.changeCount
    }

    public func readString() -> String? {
        guard let types = pasteboard.types, types.contains(.string) else {
            return nil
        }
        return pasteboard.string(forType: .string)
    }
}

/// Polls `NSPasteboard.general.changeCount` and only reads the clipboard text
/// when it actually changed. Starting the monitor records the current
/// changeCount without processing any pre-existing clipboard content.
@MainActor
public final class ClipboardMonitor {
    public typealias TextHandler = @MainActor (String) -> Void

    public var onText: TextHandler?
    public var onStateChange: ((Bool) -> Void)?

    public private(set) var isRunning = false

    private let clipboard: ClipboardReading
    private let pollInterval: TimeInterval
    private var lastChangeCount = 0
    private var pollTask: Task<Void, Never>?
    /// Prevents App Nap from throttling the poll loop when the main window is
    /// closed, minimized or hidden while the process keeps running.
    private var activityToken: NSObjectProtocol?

    public init(
        clipboard: ClipboardReading? = nil,
        pollInterval: TimeInterval = 0.5
    ) {
        self.clipboard = clipboard ?? SystemClipboard()
        self.pollInterval = pollInterval
    }

    /// Starts polling. Calling start while already running is a no-op, so a
    /// single task is ever created.
    public func start() {
        guard pollTask == nil else { return }
        // Snapshot the current state so historical clipboard content is not
        // auto-downloaded when the feature is enabled.
        lastChangeCount = clipboard.changeCount
        isRunning = true
        activityToken = ProcessInfo.processInfo.beginActivity(
            options: [.userInitiatedAllowingIdleSystemSleep],
            reason: "Monitoring clipboard for Instagram links"
        )
        onStateChange?(true)

        let interval = max(pollInterval, 0.01)
        let nanos = UInt64(interval * 1_000_000_000)
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    try await Task.sleep(nanoseconds: nanos)
                } catch {
                    break
                }
                guard let self, !Task.isCancelled else { break }
                self.pollOnce()
            }
        }
    }

    /// Stops polling and cancels the polling task immediately.
    public func stop() {
        guard pollTask != nil || isRunning else { return }
        pollTask?.cancel()
        pollTask = nil
        endActivity()
        if isRunning {
            isRunning = false
            onStateChange?(false)
        }
    }

    private func endActivity() {
        if let token = activityToken {
            ProcessInfo.processInfo.endActivity(token)
            activityToken = nil
        }
    }

    /// Reads the clipboard only when changeCount changed. Exposed for tests.
    public func pollOnce() {
        let current = clipboard.changeCount
        guard current != lastChangeCount else { return }
        lastChangeCount = current
        guard let text = clipboard.readString(), !text.isEmpty else { return }
        onText?(text)
    }

    deinit {
        pollTask?.cancel()
        if let token = activityToken {
            ProcessInfo.processInfo.endActivity(token)
        }
    }
}
