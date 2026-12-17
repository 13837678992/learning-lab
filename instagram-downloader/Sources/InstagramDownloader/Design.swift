import SwiftUI
import InstagramDownloaderCore

extension JobState {
    var tint: Color {
        switch self {
        case .queued: return .secondary
        case .running: return .accentColor
        case .completed: return .green
        case .failed: return .red
        case .paused: return .orange
        case .cancelled: return .secondary
        }
    }

    var systemImage: String {
        switch self {
        case .queued: return "clock"
        case .running: return "arrow.down.circle.fill"
        case .completed: return "checkmark.circle.fill"
        case .failed: return "exclamationmark.triangle.fill"
        case .paused: return "pause.circle.fill"
        case .cancelled: return "xmark.circle"
        }
    }
}

extension FailureCategory {
    var systemImage: String {
        switch self {
        case .rateLimited: return "hourglass"
        case .loginRequired: return "person.crop.circle.badge.exclamationmark"
        case .verificationRequired: return "checkmark.shield"
        case .cookieAccess: return "lock.trianglebadge.exclamationmark"
        case .fileAccess: return "folder.badge.questionmark"
        case .network: return "wifi.exclamationmark"
        case .notFound: return "questionmark.folder"
        case .privateContent: return "lock"
        case .videoDependency: return "film"
        case .noMedia: return "photo.on.rectangle.angled"
        case .toolMissing: return "wrench.and.screwdriver"
        case .unsupported: return "link.badge.plus"
        case .unknown: return "exclamationmark.circle"
        }
    }
}

struct CardBackground: ViewModifier {
    var padding: CGFloat = 18

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color(nsColor: .controlBackgroundColor).opacity(0.72))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .strokeBorder(Color.primary.opacity(0.07), lineWidth: 1)
            )
    }
}

extension View {
    func card(padding: CGFloat = 18) -> some View {
        modifier(CardBackground(padding: padding))
    }
}

struct StatusBadge: View {
    let text: String
    let tint: Color
    var icon: String?

    var body: some View {
        HStack(spacing: 4) {
            if let icon {
                Image(systemName: icon)
                    .font(.system(size: 9, weight: .semibold))
            }
            Text(text)
                .font(.system(size: 11, weight: .semibold))
        }
        .foregroundStyle(tint)
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(tint.opacity(0.12), in: Capsule())
    }
}

struct CountChip: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 3) {
            Image(systemName: icon)
                .font(.system(size: 9))
            Text(text)
                .font(.system(size: 11, weight: .medium))
        }
        .foregroundStyle(.secondary)
        .padding(.horizontal, 6)
        .padding(.vertical, 2)
        .background(Color.primary.opacity(0.05), in: Capsule())
    }
}

struct IconButton: View {
    let systemImage: String
    let help: String
    var tint: Color = .secondary
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 13, weight: .semibold))
                .frame(width: 26, height: 24)
        }
        .buttonStyle(.borderless)
        .foregroundStyle(tint)
        .help(help)
    }
}

extension Date {
    var shortRelativeDescription: String {
        let interval = Date().timeIntervalSince(self)
        if interval >= -5 && interval < 15 { return "刚刚" }
        if interval >= 15 && interval < 60 { return "\(Int(interval)) 秒前" }
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.unitsStyle = .short
        let text = formatter.localizedString(for: self, relativeTo: Date())
        return text.replacingOccurrences(of: "后", with: "前")
    }
}
