import Foundation

/// Extracts Instagram post links from arbitrary clipboard text.
///
/// The extractor is intentionally strict: it scans for `instagram.com/...`
/// tokens, then hands each candidate to `LinkParser` for full URLComponents
/// validation. Profile links and non-media pages are ignored so clipboard
/// auto-download can never mass-download a profile.
public enum ClipboardLinkExtractor {
    // Only ASCII URL characters are consumed, so links embedded in Chinese or
    // other CJK text are still extracted cleanly.
    private static let candidateRegex = try! NSRegularExpression(
        pattern: "(?:https?://)?(?:[A-Za-z0-9-]+\\.)*instagram\\.com/[A-Za-z0-9._~:/?#\\[\\]@!$&'()*+,;=%-]*",
        options: [.caseInsensitive]
    )

    private static let leadingBoundaryRejects: Set<Unicode.Scalar> = {
        var set = Set<Unicode.Scalar>()
        for scalar in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-@:/".unicodeScalars {
            set.insert(scalar)
        }
        return set
    }()

    private static let trailingPunctuation: Set<Character> = [
        ".", ",", ";", ":", "!", "?", ")", "]", "}", "\"", "'", ">"
    ]

    /// Returns canonical post links in first-seen order, de-duplicated by
    /// canonical URL (tracking query parameters removed).
    public static func extractPostLinks(from text: String) -> [ParsedInstagramLink] {
        guard !text.isEmpty else { return [] }
        let nsText = text as NSString
        let matches = candidateRegex.matches(
            in: text,
            options: [],
            range: NSRange(location: 0, length: nsText.length)
        )

        var links: [ParsedInstagramLink] = []
        var seen = Set<String>()

        for match in matches {
            guard var candidate = nsText.substring(with: match.range) as String? else { continue }
            candidate = trimTrailingPunctuation(candidate)
            guard !candidate.isEmpty else { continue }

            let lower = candidate.lowercased()
            let hasScheme = lower.hasPrefix("https://") || lower.hasPrefix("http://")
            let start = match.range.location
            if start > 0 {
                let previous = nsText.character(at: start - 1)
                if let scalar = Unicode.Scalar(UInt32(previous)) {
                    // `https://` may legitimately follow ':' or '('; a bare
                    // domain must not be part of a longer host/word.
                    let reject = hasScheme
                        ? CharacterSet.alphanumerics.contains(scalar) || scalar == "_"
                        : leadingBoundaryRejects.contains(scalar)
                    if reject { continue }
                }
            }

            let normalized = hasScheme ? candidate : "https://" + candidate

            guard case .success(let link) = LinkParser.parse(normalized) else { continue }
            // Clipboard auto-download only accepts media posts; profile links
            // must go through the manual confirmation flow.
            guard link.kind == .post, let shortcode = link.shortcode, !shortcode.isEmpty else {
                continue
            }
            guard seen.insert(link.canonicalURL).inserted else { continue }
            links.append(link)
        }
        return links
    }

    private static func trimTrailingPunctuation(_ value: String) -> String {
        var result = value
        while let last = result.last, trailingPunctuation.contains(last) {
            result.removeLast()
        }
        return result
    }
}

public struct ClipboardAutoDownloadOutcome: Equatable, Sendable {
    public var enqueued: [ParsedInstagramLink]
    public var duplicates: [ParsedInstagramLink]
    public var needsTool: Bool

    public init(
        enqueued: [ParsedInstagramLink] = [],
        duplicates: [ParsedInstagramLink] = [],
        needsTool: Bool = false
    ) {
        self.enqueued = enqueued
        self.duplicates = duplicates
        self.needsTool = needsTool
    }

    public var didEnqueue: Bool { !enqueued.isEmpty }
}

/// Reuses the existing DownloadManager and HistoryStore to deduplicate
/// clipboard-triggered downloads against queued/running/completed work.
@MainActor
public final class ClipboardAutoDownloadCoordinator {
    private let manager: DownloadManager
    private let history: HistoryStore

    /// Returns the current download options. Returning nil means gallery-dl is
    /// unavailable and the link cannot be dispatched.
    public var optionsProvider: (() -> DownloadOptions?)?

    public init(manager: DownloadManager, history: HistoryStore) {
        self.manager = manager
        self.history = history
    }

    public func handle(text: String) -> ClipboardAutoDownloadOutcome {
        let links = ClipboardLinkExtractor.extractPostLinks(from: text)
        guard !links.isEmpty else { return ClipboardAutoDownloadOutcome() }

        guard let options = optionsProvider?() else {
            return ClipboardAutoDownloadOutcome(needsTool: true)
        }

        var toEnqueue: [ParsedInstagramLink] = []
        var duplicates: [ParsedInstagramLink] = []
        for link in links {
            if shouldEnqueue(link) {
                toEnqueue.append(link)
            } else {
                duplicates.append(link)
            }
        }

        guard !toEnqueue.isEmpty else {
            return ClipboardAutoDownloadOutcome(enqueued: [], duplicates: duplicates)
        }

        let requests = toEnqueue.map {
            DownloadRequest.post(link: $0, options: options, origin: .clipboard)
        }
        manager.enqueue(requests)
        manager.startIfIdle()
        return ClipboardAutoDownloadOutcome(enqueued: toEnqueue, duplicates: duplicates)
    }

    /// Returns false when the same post is already queued/running/paused,
    /// already completed in the current queue, or already successfully
    /// downloaded in history. Failed/cancelled tasks are allowed to be
    /// re-triggered by copying the link again.
    public func shouldEnqueue(_ link: ParsedInstagramLink) -> Bool {
        let canonical = link.canonicalURL

        for job in manager.jobs where job.request.kind == .post {
            guard job.request.sourceURL == canonical else { continue }
            switch job.state {
            case .queued, .running, .paused, .completed:
                return false
            case .failed, .cancelled:
                continue
            }
        }

        // History is sorted newest first; only the most recent outcome for the
        // post matters. An older completed entry must not block a re-copy
        // after a failed manual re-download.
        if let latest = history.entries.first(where: {
            $0.kind == .post && $0.sourceURL == canonical
        }) {
            return latest.state != .completed
        }
        return true
    }
}
