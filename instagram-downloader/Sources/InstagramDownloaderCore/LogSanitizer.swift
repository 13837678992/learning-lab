import Foundation

/// Redacts anything that could carry credentials or signed CDN URLs before
/// text reaches the UI, disk, or the system log.
public enum LogSanitizer {
    private static let ansiRegex = try! NSRegularExpression(pattern: "\\x1B\\[[0-9;?]*[A-Za-z]")
    private static let urlRegex = try! NSRegularExpression(pattern: "https?://[^\\s\"'<>]+", options: [.caseInsensitive])
    private static let cookieHeaderRegex = try! NSRegularExpression(pattern: "(?i)cookie\\s*:\\s*[^\\n]*")
    private static let tokenRegex = try! NSRegularExpression(
        pattern: "(?i)\\b(sessionid|csrftoken|ds_user_id|rur|mid|ig_did|datr|token|access_token|refresh_token|password)\\s*[=:]\\s*[^\\s&;,\"']+"
    )
    private static let authHeaderRegex = try! NSRegularExpression(pattern: "(?i)(authorization|bearer)\\s*[:=]?\\s*[^\\s]+")

    public static func sanitize(_ raw: String) -> String {
        var text = raw
        text = replace(ansiRegex, in: text, with: "")
        text = replace(urlRegex, in: text, with: "[链接已隐藏]")
        text = replace(cookieHeaderRegex, in: text, with: "Cookie: ***")
        text = replace(tokenRegex, in: text, with: "$1=***")
        text = replace(authHeaderRegex, in: text, with: "$1 ***")
        text = text.replacingOccurrences(of: "\r", with: " ")
        let control = CharacterSet.controlCharacters.subtracting(CharacterSet(charactersIn: "\n\t"))
        text = text.components(separatedBy: control).joined(separator: " ")
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.count > 500 {
            text = String(text.prefix(500)) + "…"
        }
        return text
    }

    public static func sanitizedLines(_ raw: String, limit: Int = 80) -> [String] {
        raw.components(separatedBy: .newlines)
            .map(sanitize)
            .filter { !$0.isEmpty }
            .suffix(limit)
            .map { $0 }
    }

    public static func summarize(_ raw: String, limit: Int = 160) -> String {
        let line = raw.components(separatedBy: .newlines)
            .map(sanitize)
            .last { !$0.isEmpty && $0 != "[链接已隐藏]" }
            ?? ""
        if line.count > limit { return String(line.prefix(limit)) + "…" }
        return line
    }

    private static func replace(_ regex: NSRegularExpression, in text: String, with template: String) -> String {
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: template)
    }
}
