import SwiftUI
import AppKit
import Combine
import InstagramDownloaderCore

enum DownloadMode: String, CaseIterable, Identifiable {
    case posts
    case profile

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .posts: return "帖子链接"
        case .profile: return "用户主页"
        }
    }

    var icon: String {
        switch self {
        case .posts: return "link"
        case .profile: return "person.crop.circle"
        }
    }
}

struct PendingProfile: Identifiable {
    let id = UUID()
    let link: ParsedInstagramLink
    let suggestedMaxPosts: Int
    let suggestedVideos: Bool
}

@MainActor
final class AppModel: ObservableObject {
    @Published var settings: AppSettings {
        didSet { settingsDidChange(oldValue) }
    }
    @Published var mode: DownloadMode = .posts
    @Published var postInput: String = ""
    @Published var profileInput: String = ""
    @Published var browserProfiles: [BrowserProfile] = []
    @Published var pendingProfile: PendingProfile?
    @Published var showToolSheet = false
    @Published var alertMessage: String?
    @Published var toast: String?

    let manager: DownloadManager
    let history: HistoryStore
    let dependencies: DependencyChecker
    let tools: ToolManager
    let clipboardMonitor: ClipboardMonitor
    let clipboardCoordinator: ClipboardAutoDownloadCoordinator
    let notifier = DownloadNotifier()

    private var didAttemptAutoInstall = false
    private var toastToken = UUID()

    init() {
        let loaded = SettingsStore.load()
        self.settings = loaded
        self.manager = DownloadManager()
        self.history = HistoryStore()
        self.dependencies = DependencyChecker()
        self.tools = ToolManager()
        let monitor = ClipboardMonitor()
        self.clipboardMonitor = monitor
        let coordinator = ClipboardAutoDownloadCoordinator(manager: manager, history: history)
        self.clipboardCoordinator = coordinator
        self.browserProfiles = BrowserProfileDetector.profiles(for: loaded.browser)
        if let profile = loaded.browserProfile,
           !browserProfiles.contains(where: { $0.id == profile }) {
            self.settings.browserProfile = nil
        }

        coordinator.optionsProvider = { [weak self] in
            self?.makeOptions(downloadVideos: self?.settings.downloadVideos ?? false)
        }
        monitor.onText = { [weak self] text in
            self?.handleClipboardText(text)
        }

        manager.onJobTerminal = { [weak self] job in
            self?.handleTerminal(job)
        }
        tools.onToolchainChanged = { [weak self] in
            Task { @MainActor in
                await self?.refreshDependencies()
                self?.maybeAutoInstall()
            }
        }

        if settings.clipboardAutoDownload {
            notifier.requestAuthorizationIfNeeded()
            monitor.start()
        }

        Task { [weak self] in
            await self?.refreshDependencies()
            self?.maybeAutoInstall()
        }
    }

    // MARK: - Validation

    var galleryDLPath: String? {
        dependencies.snapshot.galleryDL
            ?? ToolLocator.locateGalleryDL(customPath: settings.customGalleryDLPath)?.path
    }

    var hasGalleryDL: Bool { galleryDLPath != nil }

    var batchResult: BatchParseResult {
        LinkParser.parseBatch(postInput, videosEnabled: settings.downloadVideos)
    }

    var profileResult: Result<ParsedInstagramLink, LinkParseError>? {
        let trimmed = profileInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return LinkParser.parseProfile(trimmed)
    }

    var profileError: LinkParseError? {
        guard let profileResult else { return nil }
        if case .failure(let error) = profileResult { return error }
        return nil
    }

    var canStart: Bool {
        guard hasGalleryDL else { return false }
        switch mode {
        case .posts:
            return !batchResult.links.isEmpty && batchResult.errors.isEmpty
        case .profile:
            if case .success = profileResult { return true }
            return false
        }
    }

    var startDisabledReason: String? {
        if !hasGalleryDL { return "需要先安装 gallery-dl" }
        switch mode {
        case .posts:
            if postInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "请粘贴 Instagram 帖子链接" }
            if !batchResult.errors.isEmpty { return "请先修正无效链接" }
            if batchResult.links.isEmpty { return "没有可下载的链接" }
        case .profile:
            if profileInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "请输入用户名或主页链接" }
            if let profileError { return profileError.localizedDescription }
        }
        return nil
    }

    var appVersion: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "开发构建"
    }

    var appBuild: String {
        Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "—"
    }

    var versionSummary: String {
        "版本 \(appVersion)（Build \(appBuild)）"
    }

    /// Plain-text version report for bug reports. Contains no credentials.
    var diagnosticSummary: String {
        let os = ProcessInfo.processInfo.operatingSystemVersion
        let lines = [
            "Instagram Downloader \(appVersion) (Build \(appBuild))",
            "macOS \(os.majorVersion).\(os.minorVersion).\(os.patchVersion)",
            "gallery-dl: \(dependencies.snapshot.galleryDLVersion ?? "未安装")",
            "yt-dlp: \(dependencies.snapshot.ytDlpVersion ?? "未检测到")",
            "Homebrew: \(dependencies.snapshot.brewVersion ?? "未检测到")",
            "统一目录保存: \(settings.unifiedDirectory ? "开启" : "关闭")",
            "剪贴板自动下载: \(settings.clipboardAutoDownload ? "开启" : "关闭")"
        ]
        return lines.joined(separator: "\n")
    }

    func copyDiagnosticSummary() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(diagnosticSummary, forType: .string)
        showToast("已复制版本信息")
    }

    func openProjectPage(_ url: URL) {
        NSWorkspace.shared.open(url)
    }

    var galleryDLVersionText: String {
        dependencies.snapshot.galleryDLVersion ?? "未安装"
    }

    // MARK: - Actions

    func start() {
        guard let options = makeOptions(downloadVideos: settings.downloadVideos) else {
            requireGalleryDL()
            return
        }
        switch mode {
        case .posts:
            let result = batchResult
            guard result.errors.isEmpty, !result.links.isEmpty else { return }
            let requests = result.links.map { DownloadRequest.post(link: $0, options: options) }
            manager.enqueue(requests)
            manager.startIfIdle()
            postInput = ""
            showToast(manager.queuePaused
                      ? "已添加 \(requests.count) 个任务，但队列处于暂停状态"
                      : "已添加 \(requests.count) 个下载任务")
        case .profile:
            guard case .success(let link) = profileResult else { return }
            pendingProfile = PendingProfile(
                link: link,
                suggestedMaxPosts: settings.profileMaxPosts,
                suggestedVideos: settings.downloadVideos
            )
        }
    }

    func confirmProfile(maxPosts: Int, includeVideos: Bool) {
        guard let pending = pendingProfile else { return }
        settings.downloadVideos = includeVideos
        settings.profileMaxPosts = min(max(maxPosts, 1), 500)
        guard let options = makeOptions(downloadVideos: includeVideos) else {
            pendingProfile = nil
            requireGalleryDL()
            return
        }
        let request = DownloadRequest.profile(
            link: pending.link,
            maxPosts: settings.profileMaxPosts,
            options: options
        )
        manager.enqueue(request)
        manager.startIfIdle()
        pendingProfile = nil
        profileInput = ""
        showToast(manager.queuePaused
                  ? "主页任务已添加，但队列处于暂停状态"
                  : "已添加主页下载任务")
    }

    func cancelPendingProfile() {
        pendingProfile = nil
    }

    func pasteFromClipboard() {
        guard let text = NSPasteboard.general.string(forType: .string)?
            .trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty else {
            showToast("剪贴板中没有文本")
            return
        }
        switch mode {
        case .posts:
            if postInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                postInput = text
            } else if !postInput.hasSuffix("\n") {
                postInput += "\n" + text
            } else {
                postInput += text
            }
        case .profile:
            profileInput = text
        }
    }

    /// Used by the menu bar. Returns false when the caller should open the
    /// main window so the user can see what went wrong.
    @discardableResult
    func pasteFromClipboardAndStart() -> Bool {
        guard let text = NSPasteboard.general.string(forType: .string)?
            .trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
            return false
        }
        mode = .posts
        postInput = text
        let result = batchResult
        guard result.errors.isEmpty, !result.links.isEmpty else { return false }
        guard hasGalleryDL else {
            requireGalleryDL()
            return false
        }
        start()
        return true
    }

    func requireGalleryDL() {
        if hasGalleryDL { return }
        alertMessage = "未找到 gallery-dl。请先在“依赖与更新”中安装，或运行 brew install gallery-dl。"
        showToolSheet = true
    }

    func resumeQueue() {
        manager.resumeQueue()
    }

    func cancelJob(_ id: UUID) {
        manager.cancel(jobID: id)
    }

    func retryJob(_ id: UUID) {
        manager.retry(jobID: id)
    }

    /// Explicit "重新下载" action: bypasses the download archive so files the
    /// user deleted can be restored. Existing files are still skipped.
    func redownloadJob(_ id: UUID) {
        guard let job = manager.jobs.first(where: { $0.id == id }),
              let options = makeOptions(downloadVideos: job.request.options.downloadVideos) else {
            requireGalleryDL()
            return
        }
        var request = job.request
        request.options = options
        request.redownloadMode = true
        request.origin = .manual
        manager.enqueue(request)
        manager.startIfIdle()
        showToast("已加入重新下载任务")
    }

    func redownloadHistoryEntry(_ entry: HistoryEntry) {
        guard let options = makeOptions(downloadVideos: entry.request.options.downloadVideos) else {
            requireGalleryDL()
            return
        }
        var request = entry.request
        request.options = options
        request.redownloadMode = true
        request.origin = .manual
        manager.enqueue(request)
        manager.startIfIdle()
        showToast("已加入重新下载任务")
    }

    func removeJob(_ id: UUID) {
        manager.remove(jobID: id)
    }

    func cancelAllJobs() {
        manager.cancelAll()
    }

    func clearFinishedJobs() {
        manager.clearFinished()
    }

    func retryAllFailedJobs() {
        manager.retryAllFailed()
    }

    func retryHistoryEntry(_ entry: HistoryEntry) {
        var request = entry.request
        if let path = galleryDLPath {
            request.options.galleryDLPath = path
        }
        manager.enqueue(request)
        manager.startIfIdle()
        showToast("已从历史重新加入队列")
    }

    func removeHistoryEntry(_ entry: HistoryEntry) {
        history.remove(entry)
    }

    func clearHistory() {
        history.clear()
    }

    // MARK: - Folders & login

    func chooseSaveDirectory() {
        let panel = NSOpenPanel()
        panel.title = "选择保存目录"
        panel.prompt = "选择"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.directoryURL = settings.saveDirectoryURL
        if panel.runModal() == .OK, let url = panel.url {
            settings.saveDirectory = url.path
        }
    }

    func resetSaveDirectory() {
        settings.saveDirectory = AppPaths.defaultSaveDirectory.path
    }

    func chooseGalleryDLExecutable() {
        let panel = NSOpenPanel()
        panel.title = "选择 gallery-dl 可执行文件"
        panel.prompt = "选择"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.showsHiddenFiles = true
        if panel.runModal() == .OK, let url = panel.url {
            guard FileManager.default.isExecutableFile(atPath: url.path) else {
                alertMessage = "所选文件不可执行。"
                return
            }
            settings.customGalleryDLPath = url.path
            Task { await refreshDependencies() }
        }
    }

    func openSaveDirectory() {
        let url = settings.saveDirectoryURL
        do {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        } catch {
            alertMessage = "无法打开保存目录：\(error.localizedDescription)"
            return
        }
        NSWorkspace.shared.open(url)
    }

    func openFolder(for job: DownloadJob) {
        let url = job.lastOutputDirectory ?? job.saveDirectoryURL
        openFolder(url)
    }

    func openFolder(for entry: HistoryEntry) {
        openFolder(entry.request.options.saveDirectoryURL)
    }

    func openFolder(_ url: URL) {
        do {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        } catch {
            alertMessage = "无法打开文件夹：\(error.localizedDescription)"
            return
        }
        NSWorkspace.shared.open(url)
    }

    func openLogsDirectory() {
        do {
            try FileManager.default.createDirectory(at: AppPaths.logsDirectory, withIntermediateDirectories: true)
            NSWorkspace.shared.open(AppPaths.logsDirectory)
        } catch {
            alertMessage = "无法打开日志目录：\(error.localizedDescription)"
        }
    }

    func openLoginPage() {
        let url = URL(string: "https://www.instagram.com/accounts/login/")!
        if let appURL = NSWorkspace.shared.urlForApplication(withBundleIdentifier: settings.browser.bundleIdentifier) {
            let configuration = NSWorkspace.OpenConfiguration()
            configuration.activates = true
            NSWorkspace.shared.open([url], withApplicationAt: appURL, configuration: configuration) { _, error in
                if let error {
                    Task { @MainActor in
                        self.alertMessage = "无法打开浏览器：\(error.localizedDescription)"
                    }
                }
            }
        } else {
            NSWorkspace.shared.open(url)
        }
    }

    func openProjectHomepage() {
        NSWorkspace.shared.open(AppPaths.galleryDLURL)
    }

    // MARK: - Tools & updates

    func refreshDependencies() async {
        await dependencies.refresh(customGalleryDLPath: settings.customGalleryDLPath)
        tools.updateSnapshot(dependencies.snapshot)
        objectWillChange.send()
    }

    func checkToolUpdates() {
        showToolSheet = true
        Task { await tools.checkForUpdates(customGalleryDLPath: settings.customGalleryDLPath) }
    }

    func updateGalleryDL() {
        showToolSheet = true
        Task { await tools.updateGalleryDL() }
    }

    func installGalleryDL() {
        showToolSheet = true
        Task { await tools.installGalleryDL(customGalleryDLPath: settings.customGalleryDLPath) }
    }

    func cancelToolOperation() {
        tools.cancelCurrentOperation()
    }

    private func maybeAutoInstall() {
        guard !dependencies.snapshot.hasGalleryDL else { return }
        guard dependencies.snapshot.hasBrew else {
            showToolSheet = true
            return
        }
        guard !didAttemptAutoInstall, !tools.isBusy else { return }
        didAttemptAutoInstall = true
        Task {
            await tools.installGalleryDL(customGalleryDLPath: settings.customGalleryDLPath)
            await refreshDependencies()
            if !dependencies.snapshot.hasGalleryDL {
                showToolSheet = true
            }
        }
    }

    // MARK: - Internals

    private func makeOptions(downloadVideos: Bool) -> DownloadOptions? {
        guard let path = galleryDLPath else { return nil }
        return DownloadOptions(
            saveDirectory: settings.saveDirectory,
            browser: settings.browser,
            browserProfile: settings.browserProfile,
            downloadVideos: downloadVideos,
            galleryDLPath: path,
            autoRetryCount: settings.autoRetryCount,
            unifiedDirectory: settings.unifiedDirectory
        )
    }

    private func settingsDidChange(_ oldValue: AppSettings) {
        SettingsStore.save(settings)
        if oldValue.browser != settings.browser {
            refreshProfiles()
        }
        if oldValue.customGalleryDLPath != settings.customGalleryDLPath {
            Task { await refreshDependencies() }
        }
        if oldValue.clipboardAutoDownload != settings.clipboardAutoDownload {
            if settings.clipboardAutoDownload {
                notifier.requestAuthorizationIfNeeded()
                clipboardMonitor.start()
            } else {
                clipboardMonitor.stop()
            }
        }
    }

    // MARK: - Clipboard auto download

    var isClipboardMonitoring: Bool {
        clipboardMonitor.isRunning
    }

    func setClipboardAutoDownload(_ enabled: Bool) {
        if settings.clipboardAutoDownload != enabled {
            settings.clipboardAutoDownload = enabled
        }
    }

    func setUnifiedDirectory(_ enabled: Bool) {
        if settings.unifiedDirectory != enabled {
            settings.unifiedDirectory = enabled
            showToast(enabled ? "已开启统一目录保存，仅影响后续新任务" : "已关闭统一目录保存")
        }
    }

    func handleClipboardText(_ text: String) {
        let outcome = clipboardCoordinator.handle(text: text)
        guard !outcome.enqueued.isEmpty || outcome.needsTool else {
            if !outcome.duplicates.isEmpty {
                showToast("链接已在队列或已下载，已忽略重复任务")
            }
            return
        }
        if outcome.needsTool {
            requireGalleryDL()
            return
        }
        if let content = AutoDownloadNotification.enqueued(count: outcome.enqueued.count) {
            notifier.post(content)
        }
        showToast("已自动加入 \(outcome.enqueued.count) 个下载任务")
    }

    private func refreshProfiles() {
        browserProfiles = BrowserProfileDetector.profiles(for: settings.browser)
        if let profile = settings.browserProfile,
           !browserProfiles.contains(where: { $0.id == profile }) {
            settings.browserProfile = nil
        }
    }

    private func handleTerminal(_ job: DownloadJob) {
        history.record(job: job)
        if let content = AutoDownloadNotification.terminal(for: job) {
            notifier.post(content)
        }
        if job.state == .completed, settings.autoOpenAfterDownload {
            if let url = job.lastOutputDirectory {
                openFolder(url)
            } else {
                openFolder(job.saveDirectoryURL)
            }
        }
    }

    func showToast(_ text: String) {
        toast = text
        let token = UUID()
        toastToken = token
        Task {
            try? await Task.sleep(nanoseconds: 2_600_000_000)
            if toastToken == token { toast = nil }
        }
    }
}
