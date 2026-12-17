import SwiftUI
import InstagramDownloaderCore

private enum HistoryFilter: String, CaseIterable, Identifiable {
    case all
    case completed
    case failed

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .all: return "全部"
        case .completed: return "已完成"
        case .failed: return "失败"
        }
    }
}

struct HistorySidebarView: View {
    @ObservedObject var history: HistoryStore
    @ObservedObject var model: AppModel
    @State private var filter: HistoryFilter = .all
    @State private var showClearConfirmation = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Label("下载历史", systemImage: "clock.arrow.circlepath")
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                Picker("", selection: $filter) {
                    ForEach(HistoryFilter.allCases) { item in
                        Text(item.displayName).tag(item)
                    }
                }
                .labelsHidden()
                .pickerStyle(.menu)
                .controlSize(.small)
                .frame(width: 86)

                Button {
                    showClearConfirmation = true
                } label: {
                    Image(systemName: "trash")
                        .font(.system(size: 11))
                }
                .buttonStyle(.borderless)
                .help("清空历史")
                .disabled(history.entries.isEmpty)
            }
            .padding(.horizontal, 16)
            .padding(.top, 18)
            .padding(.bottom, 10)

            Divider().opacity(0.6)

            if filteredEntries.isEmpty {
                VStack(spacing: 7) {
                    Image(systemName: "clock")
                        .font(.system(size: 24, weight: .light))
                        .foregroundStyle(.tertiary)
                    Text(filter == .all ? "还没有下载历史" : "没有匹配的记录")
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(filteredEntries) { entry in
                            HistoryRow(entry: entry, model: model)
                            Divider().opacity(0.4).padding(.leading, 40)
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .background(.ultraThinMaterial)
        .confirmationDialog(
            "清空全部下载历史？",
            isPresented: $showClearConfirmation,
            titleVisibility: .visible
        ) {
            Button("清空历史", role: .destructive) {
                model.clearHistory()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会删除历史记录，不会删除已经下载的图片。")
        }
    }

    private var filteredEntries: [HistoryEntry] {
        switch filter {
        case .all:
            return history.entries
        case .completed:
            return history.entries.filter { $0.state == .completed }
        case .failed:
            return history.entries.filter(\.isFailure)
        }
    }
}

private struct HistoryRow: View {
    let entry: HistoryEntry
    @ObservedObject var model: AppModel

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: entry.state.systemImage)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(entry.state.tint)
                .frame(width: 16, height: 16)
                .padding(.top, 2)

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 4) {
                    Image(systemName: entry.kind == .profile ? "person.crop.circle" : "photo.on.rectangle")
                        .font(.system(size: 9))
                        .foregroundStyle(.tertiary)
                    Text(entry.title)
                        .font(.system(size: 11.5, weight: .medium))
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    Text(entry.date.shortRelativeDescription)
                        .font(.system(size: 9.5))
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                }

                HStack(spacing: 6) {
                    if entry.images > 0 {
                        Text("图片 \(entry.images)")
                    }
                    if entry.videos > 0 {
                        Text("视频 \(entry.videos)")
                    }
                    if entry.skipped > 0 {
                        Text("跳过 \(entry.skipped)")
                    }
                    if entry.images + entry.videos + entry.skipped == 0 {
                        Text(entry.state.displayName)
                    }
                }
                .font(.system(size: 9.5))
                .foregroundStyle(.tertiary)

                if let message = entry.message, entry.isFailure {
                    Text(message)
                        .font(.system(size: 9.5))
                        .foregroundStyle(.red.opacity(0.9))
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }

                HStack(spacing: 8) {
                    if entry.isFailure {
                        Button("重试") {
                            model.retryHistoryEntry(entry)
                        }
                        .buttonStyle(.link)
                        .font(.system(size: 10))
                    } else if entry.kind == .post {
                        Button("重新下载") {
                            model.redownloadHistoryEntry(entry)
                        }
                        .buttonStyle(.link)
                        .font(.system(size: 10))
                    }
                    Button("打开目录") {
                        model.openFolder(for: entry)
                    }
                    .buttonStyle(.link)
                    .font(.system(size: 10))
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        .contextMenu {
            if entry.isFailure {
                Button("重新加入队列") { model.retryHistoryEntry(entry) }
            } else if entry.kind == .post {
                Button("重新下载（恢复已删除文件）") { model.redownloadHistoryEntry(entry) }
            }
            Button("打开目录") { model.openFolder(for: entry) }
            Button("复制原始链接") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(entry.sourceURL, forType: .string)
            }
            Divider()
            Button("删除这条记录") { model.removeHistoryEntry(entry) }
        }
    }
}
