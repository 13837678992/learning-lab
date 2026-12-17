import SwiftUI
import InstagramDownloaderCore

struct InputCardView: View {
    @ObservedObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Picker("下载类型", selection: $model.mode) {
                    ForEach(DownloadMode.allCases) { mode in
                        Text(mode.displayName).tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(width: 230)

                Spacer()

                if model.mode == .posts {
                    let result = model.batchResult
                    if !result.links.isEmpty {
                        StatusBadge(text: "\(result.links.count) 个链接", tint: .accentColor, icon: "link")
                    }
                    if !result.errors.isEmpty {
                        StatusBadge(text: "\(result.errors.count) 个无效", tint: .red, icon: "exclamationmark")
                    }
                }
            }

            if model.mode == .posts {
                postsSection
            } else {
                profileSection
            }

            Divider().opacity(0.6)

            optionsSection

            HStack(alignment: .center, spacing: 10) {
                if let reason = model.startDisabledReason {
                    Label(reason, systemImage: "info.circle")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                } else if model.manager.queuePaused {
                    Label("队列已暂停，开始后需手动恢复", systemImage: "pause.circle")
                        .font(.system(size: 11))
                        .foregroundStyle(.orange)
                }

                Spacer()

                Text("⌘⇧D")
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
                    .fixedSize()
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 6))

                Button {
                    model.start()
                } label: {
                    Label("开始下载", systemImage: "arrow.down.circle.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .padding(.horizontal, 6)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!model.canStart)
                .help("开始下载（⌘⇧D）")
            }
        }
        .card()
    }

    private var postsSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("Instagram 链接", systemImage: "link")
                    .font(.system(size: 12, weight: .semibold))
                Text("每行一个链接，支持多图帖子")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    model.pasteFromClipboard()
                } label: {
                    Label("粘贴", systemImage: "doc.on.clipboard")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                if !model.postInput.isEmpty {
                    Button("清空") { model.postInput = "" }
                        .buttonStyle(.plain)
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
            }

            ZStack(alignment: .topLeading) {
                TextEditor(text: $model.postInput)
                    .font(.system(size: 12.5, design: .monospaced))
                    .scrollContentBackground(.hidden)
                    .padding(6)
                    .frame(minHeight: 108, maxHeight: 150)
                    .background(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(Color(nsColor: .textBackgroundColor).opacity(0.72))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .strokeBorder(Color.primary.opacity(0.09), lineWidth: 1)
                    )

                if model.postInput.isEmpty {
                    Text("在这里粘贴 Instagram 帖子链接\n每行一个，支持多图帖子")
                        .font(.system(size: 12, design: .rounded))
                        .foregroundStyle(.tertiary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 12)
                        .allowsHitTesting(false)
                }
            }

            let errors = model.batchResult.errors
            if !errors.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(errors.prefix(3)) { error in
                        Label(error.message, systemImage: "xmark.circle.fill")
                            .font(.system(size: 11))
                            .foregroundStyle(.red)
                            .lineLimit(1)
                    }
                    if errors.count > 3 {
                        Text("还有 \(errors.count - 3) 个无效链接…")
                            .font(.system(size: 11))
                            .foregroundStyle(.red.opacity(0.8))
                    }
                }
            }
        }
    }

    private var profileSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("用户名或 Instagram 主页链接", systemImage: "person.crop.circle")
                .font(.system(size: 12, weight: .semibold))

            HStack(spacing: 8) {
                TextField(
                    "@username 或 https://www.instagram.com/username/",
                    text: $model.profileInput
                )
                .textFieldStyle(.roundedBorder)
                .font(.system(size: 12.5, design: .monospaced))

                Button {
                    model.pasteFromClipboard()
                } label: {
                    Label("粘贴", systemImage: "doc.on.clipboard")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            HStack(spacing: 14) {
                Stepper(value: Binding(
                    get: { model.settings.profileMaxPosts },
                    set: { model.settings.profileMaxPosts = min(max($0, 1), 500) }
                ), in: 1...500) {
                    Text("最多下载 \(model.settings.profileMaxPosts) 条帖子")
                        .font(.system(size: 12))
                }
                .fixedSize()

                Text(model.settings.downloadVideos
                     ? "范围：最新帖子（可能包含视频）"
                     : "范围：最新图片帖子，不含 Reels / 视频")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }

            if let error = model.profileError {
                Label(error.localizedDescription, systemImage: "xmark.circle.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(.red)
            } else if case .success(let link) = model.profileResult {
                Label("将下载 \(link.username.map { "@\($0)" } ?? "该主页") 的公开内容", systemImage: "checkmark.circle.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(.green)
            }

            Text("开始前会再次确认下载范围与最大帖子数量。")
                .font(.system(size: 10.5))
                .foregroundStyle(.tertiary)
        }
    }

    private var optionsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 18) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("登录来源")
                        .font(.system(size: 10.5, weight: .medium))
                        .foregroundStyle(.secondary)
                    HStack(spacing: 6) {
                        Picker("", selection: $model.settings.browser) {
                            ForEach(BrowserKind.allCases) { browser in
                                Text(browser.displayName).tag(browser)
                            }
                        }
                        .labelsHidden()
                        .frame(width: 110)

                        if model.settings.browser.supportsProfiles {
                            Picker("", selection: $model.settings.browserProfile) {
                                Text("默认配置文件").tag(String?.none)
                                ForEach(model.browserProfiles) { profile in
                                    Text(profile.displayName).tag(String?.some(profile.id))
                                }
                            }
                            .labelsHidden()
                            .frame(width: 150)
                            .help("gallery-dl 会从所选浏览器配置文件读取 Instagram 域 Cookie")
                        } else {
                            Text("Safari 默认配置")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Spacer()

                VStack(alignment: .leading, spacing: 8) {
                    Toggle(isOn: $model.settings.downloadVideos) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("同时下载视频")
                                .font(.system(size: 12, weight: .medium))
                            Text(model.settings.downloadVideos ? "会下载视频文件" : "默认仅图片")
                                .font(.system(size: 10.5))
                                .foregroundStyle(.secondary)
                        }
                    }
                    .toggleStyle(.switch)
                    .controlSize(.small)

                    Toggle(isOn: $model.settings.unifiedDirectory) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("统一目录保存")
                                .font(.system(size: 12, weight: .medium))
                            Text(model.settings.unifiedDirectory ? "直接保存到根目录" : "按用户名/帖子分类")
                                .font(.system(size: 10.5))
                                .foregroundStyle(.secondary)
                        }
                    }
                    .toggleStyle(.switch)
                    .controlSize(.small)

                    HStack(spacing: 6) {
                        Toggle(isOn: $model.settings.clipboardAutoDownload) {
                            Text("监听剪贴板并自动下载")
                                .font(.system(size: 12, weight: .medium))
                        }
                        .toggleStyle(.switch)
                        .controlSize(.small)
                        StatusBadge(
                            text: model.isClipboardMonitoring ? "剪贴板监听中" : "剪贴板监听已关闭",
                            tint: model.isClipboardMonitoring ? .green : .secondary,
                            icon: model.isClipboardMonitoring ? "clipboard" : "clipboard"
                        )
                    }
                }
                .fixedSize()
            }

            HStack(spacing: 8) {
                Image(systemName: "folder")
                    .foregroundStyle(.secondary)
                    .font(.system(size: 11))
                Text("保存到")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                Text(AppPaths.displayPath(model.settings.saveDirectory))
                    .font(.system(size: 11.5, design: .monospaced))
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(model.settings.saveDirectory)
                Spacer()
                Button("更改…") { model.chooseSaveDirectory() }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                Button("打开") { model.openSaveDirectory() }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }

            Text("读取范围仅限 Instagram 域名的 Cookie；不会要求输入密码，也不会记录或上传认证信息。")
                .font(.system(size: 10.5))
                .foregroundStyle(.tertiary)
        }
    }
}
