import SwiftUI
import AppKit
import InstagramDownloaderCore

@main
struct InstagramDownloaderApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        Window("Instagram Downloader", id: "main") {
            ContentView()
                .environmentObject(model)
                .frame(minWidth: 960, minHeight: 660)
        }
        .defaultSize(width: 1160, height: 800)
        .windowToolbarStyle(.unified)
        .commands {
            AppCommands(model: model)
        }

        MenuBarExtra {
            MenuBarContent(model: model)
        } label: {
            MenuBarLabel(manager: model.manager)
        }
        .menuBarExtraStyle(.menu)

        Settings {
            SettingsView()
                .environmentObject(model)
                .frame(width: 640, height: 620)
        }

        Window("关于 Instagram Downloader", id: "about") {
            AboutView()
                .environmentObject(model)
        }
        .windowResizability(.contentSize)
        .defaultSize(width: 480, height: 600)
    }
}

struct MenuBarLabel: View {
    @ObservedObject var manager: DownloadManager

    var body: some View {
        Image(systemName: manager.isRunning ? "arrow.down.circle.fill" : "arrow.down.circle")
            .symbolRenderingMode(.hierarchical)
            .accessibilityLabel(manager.isRunning ? "Instagram Downloader 正在下载" : "Instagram Downloader")
    }
}

struct AppCommands: Commands {
    let model: AppModel
    @Environment(\.openWindow) private var openWindow

    var body: some Commands {
        CommandGroup(replacing: .appInfo) {
            Button("关于 Instagram Downloader") {
                openWindow(id: "about")
                NSApplication.shared.activate(ignoringOtherApps: true)
            }
        }

        CommandGroup(after: .appInfo) {
            Divider()
            Button("检查 gallery-dl 更新") {
                showMain()
                model.checkToolUpdates()
            }
            Button("更新 gallery-dl") {
                showMain()
                model.updateGalleryDL()
            }
            Button("依赖与更新…") {
                showMain()
                model.showToolSheet = true
            }
        }

        CommandMenu("下载") {
            Button("开始下载") {
                showMain()
                model.start()
            }
            .keyboardShortcut("d", modifiers: [.command, .shift])
            .disabled(!model.canStart)

            Button("从剪贴板粘贴") {
                showMain()
                model.pasteFromClipboard()
            }
            .keyboardShortcut("v", modifiers: [.command, .shift])

            Button("粘贴并开始") {
                showMain()
                _ = model.pasteFromClipboardAndStart()
            }

            Divider()

            Button("取消当前任务") {
                if let id = model.manager.currentJob?.id {
                    model.cancelJob(id)
                }
            }

            Button("恢复队列") {
                model.resumeQueue()
            }
            .disabled(!model.manager.queuePaused)

            Divider()

            Toggle("剪贴板自动下载", isOn: Binding(
                get: { model.settings.clipboardAutoDownload },
                set: { model.setClipboardAutoDownload($0) }
            ))

            Toggle("统一目录保存", isOn: Binding(
                get: { model.settings.unifiedDirectory },
                set: { model.setUnifiedDirectory($0) }
            ))

            Button("打开下载目录") {
                model.openSaveDirectory()
            }
        }
    }

    private func showMain() {
        openWindow(id: "main")
        NSApplication.shared.activate(ignoringOtherApps: true)
    }
}

struct MenuBarContent: View {
    @ObservedObject var model: AppModel
    @ObservedObject var manager: DownloadManager
    @Environment(\.openWindow) private var openWindow

    init(model: AppModel) {
        self.model = model
        self.manager = model.manager
    }

    var body: some View {
        Group {
            if let current = manager.currentJob {
                Text("正在下载：\(current.title)")
                Text(statusLine(for: current))
                    .font(.caption)
            } else if manager.queuePaused {
                Text("队列已暂停")
            } else {
                Text(manager.summary.queued > 0 ? "队列中 \(manager.summary.queued) 个任务" : "队列空闲")
            }
        }

        Divider()

        Button("打开主窗口") {
            showMain()
        }

        Button("粘贴剪贴板并开始") {
            if !model.pasteFromClipboardAndStart() {
                showMain()
            }
        }

        if let current = manager.currentJob {
            Button("取消当前任务") {
                model.cancelJob(current.id)
            }
        }

        if manager.queuePaused {
            Button("恢复队列") {
                model.resumeQueue()
            }
            Button("在浏览器中重新登录") {
                model.openLoginPage()
            }
        }

        Divider()

        Toggle("剪贴板自动下载", isOn: Binding(
            get: { model.settings.clipboardAutoDownload },
            set: { model.setClipboardAutoDownload($0) }
        ))

        Toggle("统一目录保存", isOn: Binding(
            get: { model.settings.unifiedDirectory },
            set: { model.setUnifiedDirectory($0) }
        ))

        Button("打开下载目录") {
            model.openSaveDirectory()
        }

        Divider()

        Button("检查 gallery-dl 更新") {
            showMain()
            model.checkToolUpdates()
        }

        Button("退出 Instagram Downloader") {
            NSApplication.shared.terminate(nil)
        }
        .keyboardShortcut("q")
    }

    private func statusLine(for job: DownloadJob) -> String {
        var parts: [String] = []
        if job.downloadedImages > 0 { parts.append("图片 \(job.downloadedImages)") }
        if job.downloadedVideos > 0 { parts.append("视频 \(job.downloadedVideos)") }
        if let file = job.currentFile { parts.append(file) }
        return parts.isEmpty ? "正在准备…" : parts.joined(separator: " · ")
    }

    private func showMain() {
        openWindow(id: "main")
        NSApplication.shared.activate(ignoringOtherApps: true)
    }
}
