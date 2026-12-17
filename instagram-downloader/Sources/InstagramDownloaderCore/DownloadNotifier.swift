import Foundation
import UserNotifications

/// Thin wrapper around UserNotifications. Only clipboard-origin jobs trigger
/// notifications, and permission is requested lazily when the feature is on.
@MainActor
public final class DownloadNotifier {
    private let center = UNUserNotificationCenter.current()
    private var didRequestAuthorization = false
    private var isAuthorized = false

    public init() {}

    public func requestAuthorizationIfNeeded() {
        guard !didRequestAuthorization else { return }
        didRequestAuthorization = true
        center.requestAuthorization(options: [.alert, .sound]) { [weak self] granted, _ in
            Task { @MainActor in
                self?.isAuthorized = granted
            }
        }
    }

    public func post(_ content: AutoDownloadNotification.Content) {
        guard isAuthorized else { return }
        let notification = UNMutableNotificationContent()
        notification.title = content.title
        notification.body = content.body
        let request = UNNotificationRequest(
            identifier: UUID().uuidString,
            content: notification,
            trigger: nil
        )
        center.add(request)
    }
}
