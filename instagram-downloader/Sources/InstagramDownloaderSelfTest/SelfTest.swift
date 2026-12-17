import Foundation
import InstagramDownloaderCore

struct TestFailure: Error, CustomStringConvertible {
    let message: String
    var description: String { message }
}

@main
struct SelfTestMain {
    @MainActor
    static func main() async {
        let suite = TestSuite()
        await suite.runAll()
        print("")
        print("通过 \(suite.passed)，失败 \(suite.failures.count)")
        if !suite.failures.isEmpty {
            for failure in suite.failures {
                print("  ✗ \(failure)")
            }
        }
        exit(suite.failures.isEmpty ? 0 : 1)
    }
}

@MainActor
final class TestSuite {
    var passed = 0
    var failures: [String] = []

    func runAll() async {
        await test("链接解析：帖子、Reel、分享与清理查询参数") {
            let post = try unwrap(LinkParser.parse("https://www.instagram.com/p/CabcDEF123_/?igsh=abc").get())
            try expectEqual(post.kind, .post)
            try expectEqual(post.canonicalURL, "https://www.instagram.com/p/CabcDEF123_/")
            try expectEqual(post.shortcode, "CabcDEF123_")

            let reel = try unwrap(LinkParser.parse("https://instagram.com/reel/RX12345/").get())
            try expectEqual(reel.postType, .reel)
            try expectEqual(reel.canonicalURL, "https://www.instagram.com/reel/RX12345/")

            let share = try unwrap(LinkParser.parse("https://www.instagram.com/share/p/SHARE123/").get())
            try expectEqual(share.canonicalURL, "https://www.instagram.com/p/SHARE123/")

            let bareShare = try unwrap(LinkParser.parse("https://www.instagram.com/share/BAabc123/").get())
            try expectEqual(bareShare.canonicalURL, "https://www.instagram.com/share/BAabc123/")

            let legacy = try unwrap(LinkParser.parse("https://www.instagram.com/some.user/p/LEGACY1/").get())
            try expectEqual(legacy.canonicalURL, "https://www.instagram.com/p/LEGACY1/")
        }

        await test("链接解析：严格拒绝非 Instagram 与非法链接") {
            try expectFailure(LinkParser.parse("http://www.instagram.com/p/ABC/"), .notHTTPS)
            try expectFailure(LinkParser.parse("https://instagram.com.evil.com/p/ABC/"), .notInstagram)
            try expectFailure(LinkParser.parse("https://evil.com/instagram.com/p/ABC/"), .notInstagram)
            try expectFailure(LinkParser.parse("https://www.instagram.com/explore/"), .unsupportedPath)
            try expectFailure(LinkParser.parse("https://www.instagram.com/p/a%20b/"), .unsupportedPath)
            try expectFailure(LinkParser.parse("https://www.instagram.com//p//"), .unsupportedPath)
            try expectFailure(LinkParser.parse("https://www.instagram.com/"), .unsupportedPath)
        }

        await test("链接解析：主页、批量行号与视频范围") {
            let profile = try unwrap(LinkParser.parseProfile("@Cats_Daily").get())
            try expectEqual(profile.kind, .profile)
            try expectEqual(profile.username, "Cats_Daily")
            try expectEqual(profile.canonicalURL, "https://www.instagram.com/Cats_Daily/")

            let urlProfile = try unwrap(LinkParser.parseProfile("https://www.instagram.com/m.instagram.daily/").get())
            try expectEqual(urlProfile.username, "m.instagram.daily")

            let batch = LinkParser.parseBatch("""
            https://www.instagram.com/p/OK111/

            https://evil.com/p/BAD/
            https://www.instagram.com/reel/REEL1/
            """, videosEnabled: false)
            try expectEqual(batch.links.count, 1)
            try expectEqual(batch.errors.count, 2)
            try expectEqual(batch.errors[0].line, 3)
            try expectEqual(batch.errors[1].line, 4)
            try expectEqual(batch.errors[1].error, .videoOnlyLink)

            let withVideos = LinkParser.parseBatch("https://www.instagram.com/reel/REEL1/", videosEnabled: true)
            try expectEqual(withVideos.links.count, 1)
            try expect(withVideos.errors.isEmpty, "开启视频后 Reel 应通过")
        }

        await test("命令构建：参数数组、Cookie 域、目录、archive 与视频开关") {
            let temp = try makeTempDirectory()
            let fakeTool = temp.appendingPathComponent("gallery-dl")
            try writeExecutable("#!/bin/sh\nexit 0\n", to: fakeTool)

            let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/CMD123/").get())
            let options = DownloadOptions(
                saveDirectory: temp.appendingPathComponent("out").path,
                browser: .chrome,
                browserProfile: "Default",
                downloadVideos: false,
                galleryDLPath: fakeTool.path,
                autoRetryCount: 1
            )
            let request = DownloadRequest.post(link: link, options: options)
            let progress = temp.appendingPathComponent("progress.log").path
            let command = try GalleryDLCommandBuilder.make(request: request, progressFilePath: progress)

            try expectEqual(command.arguments.last, "https://www.instagram.com/p/CMD123/")
            try expectContains(command.arguments, "--config-ignore")
            try expectContains(command.arguments, "--no-input")
            try expectContains(command.arguments, "--no-colors")
            try expectContains(command.arguments, "--download-archive")
            try expectContains(command.arguments, "chrome/instagram.com:Default")
            try expectContains(command.arguments, "extractor.instagram.videos=false")
            try expectContains(command.arguments, "extractor.instagram.previews=false")
            try expectContains(command.arguments, "extractor.instagram.covers=false")
            try expectContains(command.arguments, "extractor.instagram.audio=false")
            try expectEqual(command.arguments.filter { $0 == "--Print-to-file" }.count, 2)

            guard let directoryArg = command.arguments.first(where: { $0.hasPrefix("directory=") }) else {
                throw TestFailure(message: "缺少 directory 参数")
            }
            let jsonPart = String(directoryArg.dropFirst("directory=".count))
            let directories = try JSONDecoder().decode([String].self, from: Data(jsonPart.utf8))
            try expectEqual(directories, ["{username}", "{post_id}"])

            guard let filenameIndex = command.arguments.firstIndex(of: "--filename") else {
                throw TestFailure(message: "缺少 filename")
            }
            try expectEqual(command.arguments[filenameIndex + 1], "{num:02}.{extension}")

            let archive = command.arguments.firstIndex(of: "--download-archive").map { command.arguments[$0 + 1] } ?? ""
            try expect(archive.hasSuffix("/.instagram-downloader-archive.txt"), "archive 应在保存目录内：\(archive)")

            let profile = ParsedInstagramLink(
                kind: .profile,
                canonicalURL: "https://www.instagram.com/cat/",
                username: "cat"
            )
            var videoOptions = options
            videoOptions.downloadVideos = true
            let profileRequest = DownloadRequest.profile(link: profile, maxPosts: 12, options: videoOptions)
            let profileCommand = try GalleryDLCommandBuilder.make(request: profileRequest, progressFilePath: progress)
            try expectEqual(profileRequest.targetURL, "https://www.instagram.com/cat/posts/")
            try expectContains(profileCommand.arguments, "extractor.instagram.max-posts=12")
            try expectContains(profileCommand.arguments, "extractor.instagram.videos=true")

            var badRequest = request
            badRequest.targetURL = "https://evil.com/p/X/"
            do {
                _ = try GalleryDLCommandBuilder.make(request: badRequest, progressFilePath: progress)
                throw TestFailure(message: "非法目标链接应被拒绝")
            } catch CommandBuilderError.invalidTargetURL {
                // Expected.
            }
        }

        await test("日志脱敏：URL、Cookie、Token 不落盘") {
            let raw = "GET https://scontent.cdninstagram.com/x.jpg?token=SECRETVALUE&sessionid=COOKIEVALUE Cookie: sessionid=HEADERVALUE; csrftoken=CSRFVALUE\npath=/Users/a/01.jpg"
            let sanitized = LogSanitizer.sanitize(raw)
            try expect(!sanitized.contains("SECRETVALUE"), "token 泄露")
            try expect(!sanitized.contains("COOKIEVALUE"), "sessionid 泄露")
            try expect(!sanitized.contains("HEADERVALUE"), "Cookie 头泄露")
            try expect(!sanitized.contains("CSRFVALUE"), "csrftoken 泄露")
            try expect(!sanitized.lowercased().contains("http"), "URL 未隐藏")
            try expect(sanitized.contains("[链接已隐藏]"), "应标记隐藏链接")
            try expect(sanitized.contains("/Users/a/01.jpg"), "普通文件路径应保留")

            let ansi = LogSanitizer.sanitize("\u{001B}[1;32mok\u{001B}[0m")
            try expectEqual(ansi, "ok")
        }

        await test("错误分类：429、登录、验证、Cookie、网络、404、无媒体") {
            func context(_ stderr: String, _ code: Int32 = 1, images: Int = 0, skipped: Int = 0) -> ErrorClassifier.Context {
                ErrorClassifier.Context(
                    exitCode: code, stderr: stderr, stdout: "", images: images, videos: 0,
                    skipped: skipped, isProfile: false, videosEnabled: false
                )
            }

            let rate = try unwrap(ErrorClassifier.classify(context("HTTP 429 Too Many Requests")))
            try expectEqual(rate.category, .rateLimited)
            try expect(rate.pausesQueue, "429 应暂停队列")

            let login = try unwrap(ErrorClassifier.classify(context("AbortExtraction: HTTP redirect to login page (https://www.instagram.com/accounts/login/)")))
            try expectEqual(login.category, .loginRequired)
            try expect(login.pausesQueue, "登录失效应暂停队列")

            let challenge = try unwrap(ErrorClassifier.classify(context("checkpoint_required: please verify your account")))
            try expectEqual(challenge.category, .verificationRequired)

            let cookie = try unwrap(ErrorClassifier.classify(context("Unable to find Chrome cookies - permission denied")))
            try expectEqual(cookie.category, .cookieAccess)
            try expect(cookie.pausesQueue, "Cookie 权限问题应暂停")

            let missingCookies = try unwrap(ErrorClassifier.classify(context("[cookies][warning] Unable to find Chrome cookies")))
            try expectEqual(missingCookies.category, .cookieAccess)

            let malformedCookies = try unwrap(ErrorClassifier.classify(context("cookies: database disk image is malformed")))
            try expectEqual(malformedCookies.category, .cookieAccess)

            let network = try unwrap(ErrorClassifier.classify(context("Connection refused - Max retries exceeded")))
            try expectEqual(network.category, .network)
            try expect(network.retryable, "网络错误应可重试")

            let notFound = try unwrap(ErrorClassifier.classify(context("HTTP 404 Not Found")))
            try expectEqual(notFound.category, .notFound)

            let noMedia = try unwrap(ErrorClassifier.classify(context("", 0)))
            try expectEqual(noMedia.category, .noMedia)

            let skipped = ErrorClassifier.classify(context("", 0, skipped: 2))
            try expect(skipped == nil, "有跳过文件时不应视为失败")

            let generic = try unwrap(ErrorClassifier.classify(context("Connection reset by peer")))
            try expectEqual(generic.category, .network)
        }

        await test("进度解析：结构化事件、目录与图片/视频计数") {
            let content = """
            P|testuser|9001|1|3|01.jpg
            P|testuser|9001|2|3|clip.mp4
            A|testuser|9001|1|3|01.jpg
            A|testuser|9001|2|3|clip.mp4
            P|testuser|9001|3|3|02.webp
            A|testuser|9001|3|3|02.webp
            broken line
            """
            let records = ProgressFileParser.parse(content)
            try expectEqual(records.count, 6)
            let snapshot = ProgressFileParser.snapshot(records: records, skippedFiles: 1)
            try expectEqual(snapshot.completedImages, 2)
            try expectEqual(snapshot.completedVideos, 1)
            try expectEqual(snapshot.skippedFiles, 1)
            try expectEqual(snapshot.relativeDirectories, ["testuser/9001"])
            try expectEqual(snapshot.currentFile, "02.webp")
            try expectEqual(snapshot.resolvedUsername, "testuser")
            try expectEqual(DirectorySecurity.safeSegment("../evil"), ".._evil")
            try expectEqual(DirectorySecurity.safeSegment("a/b"), "a_b")
        }

        await test("历史记录：持久化与重新加载") {
            let temp = try makeTempDirectory()
            let file = temp.appendingPathComponent("history.json")
            let options = DownloadOptions(
                saveDirectory: temp.path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: "/bin/sh"
            )
            let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/HIST01/").get())
            var job = DownloadJob(request: .post(link: link, options: options))
            job.state = .completed
            job.downloadedImages = 3
            job.skippedFiles = 1
            job.statusMessage = "完成"
            job.finishedAt = Date()

            let store = HistoryStore(fileURL: file)
            store.record(job: job)
            try expectEqual(store.entries.count, 1)
            try expectEqual(store.entries[0].images, 3)
            try expectEqual(store.entries[0].state, .completed)

            let reloaded = HistoryStore(fileURL: file)
            try expectEqual(reloaded.entries.count, 1)
            try expectEqual(reloaded.entries[0].jobID, job.id)
            try expectEqual(reloaded.entries[0].request.sourceURL, "https://www.instagram.com/p/HIST01/")
        }

        await test("工具链：gallery-dl 存在且命令行参数受支持") {
            guard let tool = ToolLocator.locateGalleryDL() else {
                throw TestFailure(message: "未找到 gallery-dl")
            }
            let version = await ToolRunner.capture(executable: tool, arguments: ["--version"], timeout: 20)
            try expect(version.exitCode == 0, "gallery-dl --version 失败")
            try expect(!version.output.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, "版本号为空")

            let help = await ToolRunner.capture(executable: tool, arguments: ["--help"], timeout: 20)
            for option in ["--cookies-from-browser", "--download-archive", "--Print-to-file", "--sleep-429", "--config-ignore", "--no-input", "--no-colors"] {
                try expect(help.output.contains(option), "gallery-dl 当前版本缺少参数 \(option)")
            }
        }

        await test("队列：串行执行、计数与状态流转") {
            let backend = MockBackend(plans: [
                "SERIAL1": .success(images: 2),
                "SERIAL2": .success(images: 1),
                "SERIAL3": .success(images: 3)
            ])
            let manager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let requests = try ["SERIAL1", "SERIAL2", "SERIAL3"].map { try mockRequest(code: $0) }
            manager.enqueue(requests)
            manager.startIfIdle()
            try await waitUntil(timeout: 8) {
                manager.jobs.count == 3 && manager.jobs.allSatisfy { $0.state == .completed }
            }
            try expectEqual(backend.maxActive, 1)
            try expectEqual(backend.startOrder, ["SERIAL1", "SERIAL2", "SERIAL3"].map { "https://www.instagram.com/p/\($0)/" })
            try expectEqual(manager.jobs.map(\.downloadedImages), [2, 1, 3])
            try expect(!manager.isRunning, "队列结束后应停止")
        }

        await test("队列：取消当前任务后继续下一个") {
            let backend = MockBackend(plans: [
                "HANGMOCK1": .hang,
                "OKMOCK01": .success(images: 1)
            ])
            let manager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let requests = try ["HANGMOCK1", "OKMOCK01"].map { try mockRequest(code: $0) }
            let ids = manager.enqueue(requests)
            manager.startIfIdle()
            try await waitUntil { manager.jobs.first?.state == .running }
            try await Task.sleep(nanoseconds: 150_000_000)
            manager.cancel(jobID: ids[0])
            try await waitUntil(timeout: 8) {
                manager.jobs[0].state == .cancelled && manager.jobs[1].state == .completed
            }
            try expect(backend.cancelCount >= 1, "应取消底层执行器")
            try expectEqual(backend.maxActive, 1)
        }

        await test("队列：429 暂停、队列停止与恢复") {
            let backend = MockBackend(plans: [
                "RATEMOCK1": .rateLimited,
                "RATEMOCK2": .success(images: 2)
            ])
            let manager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let requests = try ["RATEMOCK1", "RATEMOCK2"].map { try mockRequest(code: $0) }
            manager.enqueue(requests)
            manager.startIfIdle()
            try await waitUntil { manager.jobs.first?.state == .paused }
            try expect(manager.queuePaused, "429 应暂停队列")
            try expectEqual(manager.jobs[1].state, .queued)
            try expectEqual(backend.startOrder.count, 1)

            backend.setPlan(.success(images: 1), for: requests[0].targetURL)
            manager.resumeQueue()
            try await waitUntil(timeout: 8) {
                manager.jobs.allSatisfy { $0.state == .completed }
            }
            try expect(!manager.queuePaused, "恢复后应解除暂停")
            try expectEqual(manager.jobs.map(\.downloadedImages), [1, 2])
        }

        await test("队列：自动重试与手动重试") {
            let backend = MockBackend(plans: ["RETRY001": .failOnceThenSuccess(images: 1)])
            let manager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let request = try mockRequest(code: "RETRY001", autoRetry: 1)
            let id = manager.enqueue(request)
            manager.startIfIdle()
            try await waitUntil(timeout: 10) { manager.jobs.first?.state == .completed }
            try expectEqual(manager.jobs[0].attempts, 2)
            try expectEqual(backend.attemptCount(for: request.targetURL), 2)

            let manualBackend = MockBackend(plans: ["RETRY002": .networkFailure])
            let manualManager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: manualBackend) },
                logDirectory: nil
            )
            let manualRequest = try mockRequest(code: "RETRY002", autoRetry: 0)
            let manualID = manualManager.enqueue(manualRequest)
            manualManager.startIfIdle()
            try await waitUntil(timeout: 8) { manualManager.jobs.first?.state == .failed }
            try expectEqual(manualManager.jobs[0].failureCategory, .network)
            manualBackend.setPlan(.success(images: 1), for: manualRequest.targetURL)
            manualManager.retry(jobID: manualID)
            try await waitUntil(timeout: 8) { manualManager.jobs.first?.state == .completed }
            try expectEqual(manualManager.jobs[0].attempts, 1)
            try expect(id != manualID, "作业 ID 应唯一")
        }

        await test("统一目录：命令构建、archive 隔离与重新下载") {
            let temp = try makeTempDirectory()
            let fakeTool = temp.appendingPathComponent("gallery-dl")
            try writeExecutable("#!/bin/sh\nexit 0\n", to: fakeTool)
            let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/UNI001/").get())
            var options = DownloadOptions(
                saveDirectory: temp.appendingPathComponent("out").path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: fakeTool.path,
                unifiedDirectory: true
            )
            let request = DownloadRequest.post(link: link, options: options)
            let progress = temp.appendingPathComponent("progress.log").path
            let command = try GalleryDLCommandBuilder.make(request: request, progressFilePath: progress)

            guard let directoryIndex = command.arguments.firstIndex(of: "--directory") else {
                throw TestFailure(message: "统一模式应使用 --directory")
            }
            try expectEqual(command.arguments[directoryIndex + 1], options.saveDirectoryURL.path)
            try expect(!command.arguments.contains("--destination"), "统一模式不应使用 --destination")
            try expect(!command.arguments.contains { $0.hasPrefix("directory=[") }, "统一模式不应再设置目录格式")
            guard let filenameIndex = command.arguments.firstIndex(of: "--filename") else {
                throw TestFailure(message: "缺少 --filename")
            }
            try expectEqual(command.arguments[filenameIndex + 1], "{username}_{post_id}_{num:02}.{extension}")
            try expectContains(command.arguments, "extractor.instagram.videos=false")
            guard let archiveIndex = command.arguments.firstIndex(of: "--download-archive") else {
                throw TestFailure(message: "统一模式应保留 archive")
            }
            let archive = command.arguments[archiveIndex + 1]
            try expect(archive.hasSuffix("/.instagram-downloader-archive-unified.txt"), "统一模式应使用独立 archive：\(archive)")

            // Nested mode keeps original behavior & archive path.
            options.unifiedDirectory = false
            let nested = try GalleryDLCommandBuilder.make(
                request: DownloadRequest.post(link: link, options: options),
                progressFilePath: progress
            )
            try expectContains(nested.arguments, "--destination")
            try expect(!nested.arguments.contains("--directory"), "关闭统一目录后不应使用 -D")
            guard let nestedArchiveIndex = nested.arguments.firstIndex(of: "--download-archive") else {
                throw TestFailure(message: "缺少 archive")
            }
            try expect(nested.arguments[nestedArchiveIndex + 1].hasSuffix("/.instagram-downloader-archive.txt"), "原 archive 路径应保持不变")

            // redownloadMode skips archive but keeps overwrite protection semantics.
            var redownload = DownloadRequest.post(link: link, options: options)
            redownload.redownloadMode = true
            let redownloadCommand = try GalleryDLCommandBuilder.make(request: redownload, progressFilePath: progress)
            try expect(!redownloadCommand.arguments.contains("--download-archive"), "重新下载应跳过 archive")
        }

        await test("统一目录：进度解析不再生成子目录，显示文件名") {
            let content = """
            P|user1|post1|1|2|user1_post1_01.jpg
            A|user1|post1|1|2|user1_post1_01.jpg
            A|user1|post1|2|2|user1_post1_02.jpg
            """
            let records = ProgressFileParser.parse(content)
            let unified = ProgressFileParser.snapshot(records: records, skippedFiles: 1, unifiedDirectory: true)
            try expectEqual(unified.completedImages, 2)
            try expect(unified.relativeDirectories.isEmpty, "统一模式不应生成相对子目录")
            try expectEqual(unified.currentFile, "user1_post1_02.jpg")
            let nested = ProgressFileParser.snapshot(records: records, skippedFiles: 1, unifiedDirectory: false)
            try expectEqual(nested.relativeDirectories, ["user1/post1"])
        }

        await test("设置兼容：旧版配置缺少新字段时默认关闭") {
            let legacy = """
            {"browser":"safari","downloadVideos":true,"saveDirectory":"/tmp/legacy","autoOpenAfterDownload":true,"autoRetryCount":2,"profileMaxPosts":33}
            """
            let settings = try JSONDecoder().decode(AppSettings.self, from: Data(legacy.utf8))
            try expectEqual(settings.browser, .safari)
            try expectEqual(settings.downloadVideos, true)
            try expectEqual(settings.saveDirectory, "/tmp/legacy")
            try expectEqual(settings.autoRetryCount, 2)
            try expectEqual(settings.profileMaxPosts, 33)
            try expectEqual(settings.unifiedDirectory, false)
            try expectEqual(settings.clipboardAutoDownload, false)

            // New fields round-trip and persist.
            var updated = settings
            updated.unifiedDirectory = true
            updated.clipboardAutoDownload = true
            let data = try JSONEncoder().encode(updated)
            let decoded = try JSONDecoder().decode(AppSettings.self, from: data)
            try expectEqual(decoded.unifiedDirectory, true)
            try expectEqual(decoded.clipboardAutoDownload, true)

            // Simulate an app restart with a fresh UserDefaults suite.
            let suiteName = "selftest.settings.\(UUID().uuidString)"
            let defaults = try unwrap(UserDefaults(suiteName: suiteName))
            defer { defaults.removePersistentDomain(forName: suiteName) }
            SettingsStore.save(updated, defaults: defaults)
            let restored = SettingsStore.load(defaults: defaults)
            try expectEqual(restored.unifiedDirectory, true)
            try expectEqual(restored.clipboardAutoDownload, true)
            try expectEqual(restored.saveDirectory, updated.saveDirectory)

            // Legacy history DownloadOptions also decodes.
            let legacyOptions = """
            {"saveDirectory":"/tmp/old","browser":"chrome","downloadVideos":false,"galleryDLPath":"/usr/bin/gallery-dl","autoRetryCount":1,"httpRetries":3,"sleepSeconds":"0.5-1.5","sleep429Seconds":"5"}
            """
            let decodedOptions = try JSONDecoder().decode(DownloadOptions.self, from: Data(legacyOptions.utf8))
            try expectEqual(decodedOptions.unifiedDirectory, false)
            try expectEqual(decodedOptions.saveDirectory, "/tmp/legacy".replacingOccurrences(of: "legacy", with: "old"))
        }

        await test("剪贴板链接识别：多链接、嵌套文本、非法域名与主页过滤") {
            let single = ClipboardLinkExtractor.extractPostLinks(from: "https://www.instagram.com/p/ABC123/?igsh=xxxx")
            try expectEqual(single.map(\.canonicalURL), ["https://www.instagram.com/p/ABC123/"])

            let noWWW = ClipboardLinkExtractor.extractPostLinks(from: "https://instagram.com/reel/REEL123/")
            try expectEqual(noWWW.map(\.canonicalURL), ["https://www.instagram.com/reel/REEL123/"])
            let reels = ClipboardLinkExtractor.extractPostLinks(from: "https://www.instagram.com/reels/REEL456/")
            try expectEqual(reels.map(\.canonicalURL), ["https://www.instagram.com/reel/REEL456/"])
            let tv = ClipboardLinkExtractor.extractPostLinks(from: "https://www.instagram.com/tv/TV789/")
            try expectEqual(tv.map(\.canonicalURL), ["https://www.instagram.com/tv/TV789/"])

            let embedded = ClipboardLinkExtractor.extractPostLinks(from: "快看这个帖子 https://www.instagram.com/p/EMB1/?utm_source=ig_web_copy_link&igsh=abc ，很好看！")
            try expectEqual(embedded.map(\.canonicalURL), ["https://www.instagram.com/p/EMB1/"])

            let multi = ClipboardLinkExtractor.extractPostLinks(from: """
            https://www.instagram.com/p/ONE1/
            https://www.instagram.com/p/TWO2/?igsh=111
            https://www.instagram.com/p/ONE1/?igsh=222
            普通文字 https://www.instagram.com/reel/THREE3/
            """)
            try expectEqual(multi.map(\.shortcode), ["ONE1", "TWO2", "THREE3"])

            let rejected = ClipboardLinkExtractor.extractPostLinks(from: """
            https://evil.com/p/BAD1/
            https://www.instagram.com.evil.com/p/BAD2/
            https://www.instagram.com/accounts/login/
            https://www.instagram.com/explore/
            https://www.instagram.com/some_user/
            https://www.instagram.com/settings/
            https://www.instagram.com/p/BAD%20X/
            https://www.instagram.com/stories/some_user/123/
            http://www.instagram.com/p/BAD3/
            just some text
            """)
            try expect(rejected.isEmpty, "不应识别非法或非媒体链接：\(rejected.map(\.canonicalURL))")

            let trailing = ClipboardLinkExtractor.extractPostLinks(from: "(https://www.instagram.com/p/TRIM1/).")
            try expectEqual(trailing.map(\.shortcode), ["TRIM1"])

            let afterColon = ClipboardLinkExtractor.extractPostLinks(from: "link:https://www.instagram.com/p/COLON1/")
            try expectEqual(afterColon.map(\.shortcode), ["COLON1"])
            let notScheme = ClipboardLinkExtractor.extractPostLinks(from: "xhttps://www.instagram.com/p/BADX1/")
            try expect(notScheme.isEmpty, "xhttps:// 不应被当作合法链接")
            let fakePrefix = ClipboardLinkExtractor.extractPostLinks(from: "https://evilinstagram.com/p/BADX2/")
            try expect(fakePrefix.isEmpty, "evilinstagram.com 不应被识别")
        }

        await test("剪贴板监听：changeCount 变化才读取、启动不平滑历史、停止即释放") {
            let clipboard = MockClipboard(text: "https://www.instagram.com/p/OLDLINK/", changeCount: 5)
            let monitor = ClipboardMonitor(clipboard: clipboard, pollInterval: 0.02)
            var received: [String] = []
            var states: [Bool] = []
            monitor.onText = { received.append($0) }
            monitor.onStateChange = { states.append($0) }

            monitor.start()
            monitor.start()
            try expect(monitor.isRunning, "启动后应处于运行状态")
            try expectEqual(states, [true], "重复启动不应创建多个监听任务")
            try expectEqual(clipboard.changeCount, 5)
            try await Task.sleep(nanoseconds: 120_000_000)
            try expect(received.isEmpty, "启用监听时不应下载历史遗留链接")

            // Same changeCount: must not read again.
            monitor.pollOnce()
            try expect(received.isEmpty, "changeCount 未变化不应读取")

            clipboard.set("https://www.instagram.com/p/NEW1/")
            monitor.pollOnce()
            try expectEqual(received, ["https://www.instagram.com/p/NEW1/"])
            monitor.pollOnce()
            try expectEqual(received.count, 1, "同一剪贴板内容只处理一次")

            clipboard.setTextOnly("https://www.instagram.com/p/NEW2/")
            monitor.pollOnce()
            try expectEqual(received.count, 1, "changeCount 未变化时即使文本变化也不读取")

            clipboard.set("second")
            monitor.stop()
            monitor.stop()
            try expect(!monitor.isRunning, "停止后应不再运行")
            try expectEqual(states, [true, false], "停止应只触发一次状态变化")
            clipboard.set("https://www.instagram.com/p/AFTERSTOP/")
            try await Task.sleep(nanoseconds: 100_000_000)
            try expectEqual(received.count, 1, "关闭监听后不应再处理")
        }

        await test("剪贴板自动下载：入队、去重、失败可重新复制") {
            let backend = MockBackend(plans: [
                "CLIP1": .success(images: 1),
                "CLIP2": .success(images: 2),
                "CLIPFAIL": .networkFailure
            ])
            let manager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let historyFile = FileManager.default.temporaryDirectory
                .appendingPathComponent("clipboard-history-\(UUID().uuidString).json")
            let history = HistoryStore(fileURL: historyFile)
            manager.onJobTerminal = { job in history.record(job: job) }

            let coordinator = ClipboardAutoDownloadCoordinator(manager: manager, history: history)
            let options = DownloadOptions(
                saveDirectory: FileManager.default.temporaryDirectory.appendingPathComponent("clip-out").path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: "/bin/sh",
                autoRetryCount: 0
            )
            coordinator.optionsProvider = { options }

            // Non-Instagram text: no task.
            let ignored = coordinator.handle(text: "hello world")
            try expect(ignored.enqueued.isEmpty && ignored.duplicates.isEmpty, "普通文本不应触发")

            // Multiple links in one copy.
            let outcome = coordinator.handle(text: "https://www.instagram.com/p/CLIP1/?igsh=a\nhttps://www.instagram.com/p/CLIP2/")
            try expectEqual(outcome.enqueued.map(\.shortcode), ["CLIP1", "CLIP2"])
            try expectEqual(manager.jobs.count, 2)
            try expectEqual(manager.jobs.first?.request.origin, .clipboard)
            manager.startIfIdle()
            try await waitUntil(timeout: 8) {
                manager.jobs.allSatisfy { $0.state == .completed }
            }
            try expectEqual(manager.jobs.map(\.downloadedImages), [1, 2])

            // Same link with different share params after completion: dedup.
            let duplicate = coordinator.handle(text: "https://www.instagram.com/p/CLIP1/?igsh=b")
            try expect(duplicate.enqueued.isEmpty, "已完成帖子不应重复下载")
            try expectEqual(duplicate.duplicates.map(\.shortcode), ["CLIP1"])

            // Failed task can be triggered again by re-copying the link.
            let failed = coordinator.handle(text: "https://www.instagram.com/p/CLIPFAIL/")
            try expectEqual(failed.enqueued.map(\.shortcode), ["CLIPFAIL"])
            manager.startIfIdle()
            try await waitUntil(timeout: 8) { manager.jobs.last?.state == .failed }

            backend.setPlan(.success(images: 1), for: "https://www.instagram.com/p/CLIPFAIL/")
            let retried = coordinator.handle(text: "https://www.instagram.com/p/CLIPFAIL/?igsh=x")
            try expectEqual(retried.enqueued.map(\.shortcode), ["CLIPFAIL"], "失败后重新复制应允许再次下载")
            manager.startIfIdle()
            try await waitUntil(timeout: 8) { manager.jobs.last?.state == .completed }
            try expectEqual(manager.jobs.last?.downloadedImages, 1)

            // Reel/TV links are recognized and inherit the current video
            // setting, matching the manual download behavior.
            let reelOutcome = coordinator.handle(text: "https://www.instagram.com/reel/CLIPREEL/")
            try expectEqual(reelOutcome.enqueued.map(\.shortcode), ["CLIPREEL"])
            try expectEqual(manager.jobs.last?.request.options.downloadVideos, false)

            var videoOptions = options
            videoOptions.downloadVideos = true
            coordinator.optionsProvider = { videoOptions }
            let reelAccepted = coordinator.handle(text: "https://www.instagram.com/reel/CLIPREEL2/")
            try expectEqual(reelAccepted.enqueued.map(\.shortcode), ["CLIPREEL2"])
            try expectEqual(manager.jobs.last?.request.options.downloadVideos, true)
            coordinator.optionsProvider = { options }

            // A post already completed in history (e.g. from a previous run)
            // is not downloaded again when its link is copied.
            let prehistory = HistoryStore(fileURL: FileManager.default.temporaryDirectory
                .appendingPathComponent("clipboard-history-\(UUID().uuidString).json"))
            let prelink = try unwrap(LinkParser.parse("https://www.instagram.com/p/CLIPHIST/").get())
            var prejob = DownloadJob(request: .post(link: prelink, options: options))
            prejob.state = .completed
            prejob.downloadedImages = 1
            prehistory.record(job: prejob)
            let preManager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: backend) },
                logDirectory: nil
            )
            let preCoordinator = ClipboardAutoDownloadCoordinator(manager: preManager, history: prehistory)
            preCoordinator.optionsProvider = { options }
            let preOutcome = preCoordinator.handle(text: "https://www.instagram.com/p/CLIPHIST/?igsh=zzz")
            try expect(preOutcome.enqueued.isEmpty, "历史中已完成的帖子不应重复下载")
            try expectEqual(preOutcome.duplicates.map(\.shortcode), ["CLIPHIST"])

            // Failed history allows re-copy.
            var failedJob = DownloadJob(request: .post(link: try unwrap(LinkParser.parse("https://www.instagram.com/p/CLIPHISTFAIL/").get()), options: options))
            failedJob.state = .failed
            prehistory.record(job: failedJob)
            let failedOutcome = preCoordinator.handle(text: "https://www.instagram.com/p/CLIPHISTFAIL/")
            try expectEqual(failedOutcome.enqueued.map(\.shortcode), ["CLIPHISTFAIL"], "历史中失败的帖子重新复制应可下载")
            preManager.cancelAll()

            // Duplicate while queued/running is not added.
            let queuedBackend = MockBackend(plans: ["CLIPQ": .hang])
            let queuedManager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: queuedBackend) },
                logDirectory: nil
            )
            let queuedHistory = HistoryStore(fileURL: FileManager.default.temporaryDirectory
                .appendingPathComponent("clipboard-history-\(UUID().uuidString).json"))
            let queuedCoordinator = ClipboardAutoDownloadCoordinator(manager: queuedManager, history: queuedHistory)
            queuedCoordinator.optionsProvider = { options }
            let first = queuedCoordinator.handle(text: "https://www.instagram.com/p/CLIPQ/")
            try expectEqual(first.enqueued.count, 1)
            let second = queuedCoordinator.handle(text: "https://www.instagram.com/p/CLIPQ/?igsh=dup")
            try expect(second.enqueued.isEmpty, "排队/下载中的帖子不应重复加入")
            try expectEqual(queuedManager.jobs.count, 1)
            queuedManager.cancelAll()

            // Manual and clipboard tasks share the same serial queue.
            let mixedBackend = MockBackend(plans: [
                "MIXCLIP1": .success(images: 1),
                "MIXMAN1": .success(images: 2)
            ])
            let mixedManager = DownloadManager(
                executorFactory: { request in MockDownloadExecutor(backend: mixedBackend) },
                logDirectory: nil
            )
            let mixedHistory = HistoryStore(fileURL: FileManager.default.temporaryDirectory
                .appendingPathComponent("clipboard-history-\(UUID().uuidString).json"))
            let mixedCoordinator = ClipboardAutoDownloadCoordinator(manager: mixedManager, history: mixedHistory)
            mixedCoordinator.optionsProvider = { options }
            let manualLink = try unwrap(LinkParser.parse("https://www.instagram.com/p/MIXMAN1/").get())
            mixedManager.enqueue(DownloadRequest.post(link: manualLink, options: options))
            let auto = mixedCoordinator.handle(text: "https://www.instagram.com/p/MIXCLIP1/")
            try expectEqual(auto.enqueued.map(\.shortcode), ["MIXCLIP1"])
            mixedManager.startIfIdle()
            try await waitUntil(timeout: 8) {
                mixedManager.jobs.count == 2 && mixedManager.jobs.allSatisfy { $0.state == .completed }
            }
            try expectEqual(mixedBackend.maxActive, 1, "手动与自动任务应共享串行队列")
            try expectEqual(mixedManager.jobs.first?.request.origin, nil)
            try expectEqual(mixedManager.jobs.last?.request.origin, .clipboard)
            try expectEqual(mixedManager.jobs.map(\.downloadedImages), [2, 1])
        }

        await test("自动下载通知：仅剪贴板来源且规则正确") {
            let manualJob = DownloadJob(request: try mockRequest(code: "NOTIFY0"))
            try expect(AutoDownloadNotification.terminal(for: manualJob) == nil, "手动任务不弹通知")
            var clipRequest = try mockRequest(code: "NOTIFY1")
            clipRequest.origin = .clipboard
            var job = DownloadJob(request: clipRequest)
            job.state = .completed
            job.downloadedImages = 3
            job.downloadedVideos = 1
            job.skippedFiles = 0
            let done = try unwrap(AutoDownloadNotification.terminal(for: job))
            try expectEqual(done.title, "下载完成")
            try expect(done.body.contains("图片 3 张"), "应显示图片数量")
            try expect(done.body.contains("视频 1 个"), "应显示视频数量")

            job.state = .failed
            job.failureCategory = .loginRequired
            job.failureMessage = "登录状态已失效或需要登录。"
            let failed = try unwrap(AutoDownloadNotification.terminal(for: job))
            try expectEqual(failed.title, "下载失败")
            try expect(failed.body.contains("登录状态已失效"), "应显示具体失败原因")

            job.state = .cancelled
            try expect(AutoDownloadNotification.terminal(for: job) == nil, "取消不弹失败通知")
            try expect(AutoDownloadNotification.enqueued(count: 0) == nil, "重复链接不弹通知")
            try expectEqual(AutoDownloadNotification.enqueued(count: 2)?.body, "检测到 2 个 Instagram 链接，已加入下载队列。")
        }

        await test("模拟下载进程：真实 Process、多图、重复跳过、429、取消") {
            try await runProcessIntegrationTests()
        }
    }

    // MARK: - Integration helper

    private func runProcessIntegrationTests() async throws {
        let temp = try makeTempDirectory()
        let script = temp.appendingPathComponent("fake-gallery-dl")
        try writeExecutable(fakeGalleryDLScript, to: script)
        let progressDir = temp.appendingPathComponent("progress", isDirectory: true)
        let saveDir = temp.appendingPathComponent("Instagram", isDirectory: true)
        let options = DownloadOptions(
            saveDirectory: saveDir.path,
            browser: .chrome,
            browserProfile: nil,
            downloadVideos: false,
            galleryDLPath: script.path,
            autoRetryCount: 0
        )

        func request(_ code: String) throws -> DownloadRequest {
            let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/\(code)/").get())
            return .post(link: link, options: options)
        }

        func manager() -> DownloadManager {
            DownloadManager(
                executorFactory: { _ in GalleryDLExecutor(progressDirectory: progressDir) },
                logDirectory: nil
            )
        }

        // 1. 真实进程 + 结构化进度 + 多图
        do {
            let mgr = manager()
            let req = try request("SUCCESSAAA")
            mgr.enqueue(req)
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .completed }
            let job = try unwrap(mgr.jobs.first)
            try expectEqual(job.downloadedImages, 2)
            try expectEqual(job.outputDirectories, ["testuser/SUCCESSAAA"])
            try expect(FileManager.default.fileExists(atPath: saveDir.appendingPathComponent("testuser/SUCCESSAAA/01.jpg").path), "应创建图片文件")
        }

        // 2. 重复下载：已存在文件应跳过且不覆盖
        do {
            let mgr = manager()
            let req = try request("SUCCESSAAA")
            mgr.enqueue(req)
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .completed }
            let job = try unwrap(mgr.jobs.first)
            try expectEqual(job.downloadedImages, 0)
            try expectEqual(job.skippedFiles, 2)
            try expectEqual(job.statusMessage, "已跳过：文件已存在")
        }

        // 3. 429 应暂停队列而不是继续下一个
        do {
            let mgr = manager()
            let bad = try request("RATEAAAAA")
            let good = try request("OKAAAAAAA")
            mgr.enqueue([bad, good])
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .paused }
            try expect(mgr.queuePaused, "应暂停队列")
            try expectEqual(mgr.jobs[0].failureCategory, .rateLimited)
            try expectEqual(mgr.jobs[1].state, .queued)
            try await Task.sleep(nanoseconds: 400_000_000)
            try expectEqual(mgr.jobs[1].state, .queued)
            mgr.cancelAll()
        }

        // 4. 取消真实进程后继续下一个任务
        do {
            let mgr = manager()
            let hang = try request("HANGAAAAA")
            let good = try request("OKAAAAAAA")
            let ids = mgr.enqueue([hang, good])
            mgr.startIfIdle()
            try await waitUntil(timeout: 10) { mgr.jobs.first?.state == .running }
            try await Task.sleep(nanoseconds: 500_000_000)
            let started = Date()
            mgr.cancel(jobID: ids[0])
            try await waitUntil(timeout: 12) {
                mgr.jobs[0].state == .cancelled && mgr.jobs[1].state == .completed
            }
            try expect(Date().timeIntervalSince(started) < 10, "取消耗时过长")
            try expectEqual(mgr.jobs[1].downloadedImages, 2)
        }

        // 5. 普通下载失败应产生中文错误且可重试
        do {
            let mgr = manager()
            let req = try request("FAILAAAAA")
            let id = mgr.enqueue(req)
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .failed }
            try expectEqual(mgr.jobs[0].failureCategory, .network)
            try expect(mgr.jobs[0].failureMessage?.contains("网络") == true, "应给出中文网络错误")
            try expect(mgr.jobs[0].attempts == 1, "autoRetry=0 时不应自动重试")
            _ = id
        }

        // 6. 统一目录：真实文件直接落在根目录且不创建子目录
        do {
            let unifiedSave = temp.appendingPathComponent("Unified", isDirectory: true)
            let unifiedOptions = DownloadOptions(
                saveDirectory: unifiedSave.path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: script.path,
                autoRetryCount: 0,
                unifiedDirectory: true
            )
            let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/UNIAAA111/").get())
            let request = DownloadRequest.post(link: link, options: unifiedOptions)
            let mgr = manager()
            mgr.enqueue(request)
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .completed }
            let job = try unwrap(mgr.jobs.first)
            try expectEqual(job.downloadedImages, 2)
            try expectEqual(job.outputDirectories, [])
            try expect(FileManager.default.fileExists(atPath: unifiedSave.appendingPathComponent("alice_UNIAAA111_01.jpg").path), "统一文件应在根目录")
            try expect(FileManager.default.fileExists(atPath: unifiedSave.appendingPathComponent("alice_UNIAAA111_02.jpg").path), "统一文件应在根目录")
            try expect(!FileManager.default.fileExists(atPath: unifiedSave.appendingPathComponent("alice").path), "统一模式不应创建用户子目录")
            try expect(!FileManager.default.fileExists(atPath: unifiedSave.appendingPathComponent("testuser/UNIAAA111").path), "统一模式不应创建帖子子目录")
        }

        // 7. 统一目录：不同用户/不同帖子同名序号互不覆盖
        do {
            let unifiedSave = temp.appendingPathComponent("Unified", isDirectory: true)
            let unifiedOptions = DownloadOptions(
                saveDirectory: unifiedSave.path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: script.path,
                autoRetryCount: 0,
                unifiedDirectory: true
            )
            let mgr = manager()
            let reqA = DownloadRequest.post(
                link: try unwrap(LinkParser.parse("https://www.instagram.com/p/UNIBBB222/").get()),
                options: unifiedOptions
            )
            let reqB = DownloadRequest.post(
                link: try unwrap(LinkParser.parse("https://www.instagram.com/p/UNICCC333/").get()),
                options: unifiedOptions
            )
            mgr.enqueue([reqA, reqB])
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.count == 2 && mgr.jobs.allSatisfy { $0.state == .completed } }
            for name in ["alice_UNIBBB222_01.jpg", "bob_UNICCC333_01.jpg"] {
                try expect(FileManager.default.fileExists(atPath: unifiedSave.appendingPathComponent(name).path), "缺少 \(name)")
            }
        }

        // 8. 统一目录：重复下载跳过；删除文件后重新下载可恢复且不覆盖
        do {
            let unifiedSave = temp.appendingPathComponent("Unified", isDirectory: true)
            let unifiedOptions = DownloadOptions(
                saveDirectory: unifiedSave.path,
                browser: .chrome,
                browserProfile: nil,
                downloadVideos: false,
                galleryDLPath: script.path,
                autoRetryCount: 0,
                unifiedDirectory: true
            )
            let req = DownloadRequest.post(
                link: try unwrap(LinkParser.parse("https://www.instagram.com/p/UNIAAA111/").get()),
                options: unifiedOptions
            )
            let fileURL = unifiedSave.appendingPathComponent("alice_UNIAAA111_01.jpg")
            try Data("CUSTOM-USER-DATA".utf8).write(to: fileURL)

            // Normal re-run: archive skips, user file untouched.
            let mgr = manager()
            mgr.enqueue(req)
            mgr.startIfIdle()
            try await waitUntil(timeout: 15) { mgr.jobs.first?.state == .completed }
            try expectEqual(mgr.jobs.first?.downloadedImages, 0)
            try expectEqual(try String(contentsOf: fileURL, encoding: .utf8), "CUSTOM-USER-DATA")

            // Delete file and redownload in redownloadMode: restore without overwriting other files.
            try FileManager.default.removeItem(at: fileURL)
            var redownload = req
            redownload.redownloadMode = true
            let mgr2 = manager()
            mgr2.enqueue(redownload)
            mgr2.startIfIdle()
            try await waitUntil(timeout: 15) { mgr2.jobs.first?.state == .completed }
            try expectEqual(mgr2.jobs.first?.downloadedImages, 2)
            try expect(FileManager.default.fileExists(atPath: fileURL.path), "重新下载应恢复被删除文件")

            // Existing file is not overwritten in redownload mode.
            try Data("KEEP-ME".utf8).write(to: fileURL)
            let mgr3 = manager()
            mgr3.enqueue(redownload)
            mgr3.startIfIdle()
            try await waitUntil(timeout: 15) { mgr3.jobs.first?.state == .completed }
            try expectEqual(try String(contentsOf: fileURL, encoding: .utf8), "KEEP-ME")
            try expect((mgr3.jobs.first?.skippedFiles ?? 0) >= 1, "已有文件应被跳过")
        }
    }

    // MARK: - Assertions

    func test(_ name: String, _ body: () async throws -> Void) async {
        do {
            try await body()
            passed += 1
            print("✓ \(name)")
        } catch {
            failures.append("\(name)：\(error)")
            print("✗ \(name)：\(error)")
        }
    }

    func expect(_ condition: Bool, _ message: String) throws {
        if !condition { throw TestFailure(message: message) }
    }

    func expectEqual<T: Equatable>(_ lhs: T, _ rhs: T, _ message: String = "") throws {
        if lhs != rhs {
            throw TestFailure(message: message.isEmpty ? "期望 \(rhs)，实际 \(lhs)" : "\(message)（期望 \(rhs)，实际 \(lhs)）")
        }
    }

    func expectContains(_ array: [String], _ value: String) throws {
        if !array.contains(value) {
            throw TestFailure(message: "参数数组中缺少 \(value)")
        }
    }

    func unwrap<T>(_ value: T?) throws -> T {
        guard let value else { throw TestFailure(message: "值为 nil") }
        return value
    }

    func expectFailure(_ result: Result<ParsedInstagramLink, LinkParseError>, _ error: LinkParseError) throws {
        switch result {
        case .success(let link):
            throw TestFailure(message: "应失败但解析成功：\(link.canonicalURL)")
        case .failure(let actual):
            if actual != error {
                throw TestFailure(message: "错误类型不符：期望 \(error)，实际 \(actual)")
            }
        }
    }

    func waitUntil(timeout: TimeInterval = 8, _ condition: () -> Bool) async throws {
        let start = Date()
        while !condition() {
            if Date().timeIntervalSince(start) > timeout {
                throw TestFailure(message: "等待条件超时（\(timeout)s）")
            }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    func makeTempDirectory() throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("instagram-downloader-selftest-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    func writeExecutable(_ contents: String, to url: URL) throws {
        try contents.write(to: url, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: url.path)
    }

    func mockRequest(code: String, autoRetry: Int = 0) throws -> DownloadRequest {
        let link = try unwrap(LinkParser.parse("https://www.instagram.com/p/\(code)/").get())
        let options = DownloadOptions(
            saveDirectory: FileManager.default.temporaryDirectory.appendingPathComponent("mock-out").path,
            browser: .chrome,
            browserProfile: nil,
            downloadVideos: false,
            galleryDLPath: "/bin/sh",
            autoRetryCount: autoRetry
        )
        return .post(link: link, options: options)
    }

    private var fakeGalleryDLScript: String {
        """
        #!/bin/sh
        trap 'exit 130' INT TERM
        PROG=""
        DEST="."
        UNIFIED=0
        ARCHIVE=""
        URL=""
        for a in "$@"; do URL="$a"; done
        while [ $# -gt 0 ]; do
          case "$1" in
            --destination) DEST="$2"; shift 2 ;;
            --directory) DEST="$2"; UNIFIED=1; shift 2 ;;
            --download-archive) ARCHIVE="$3"; shift 3 ;;
            --Print-to-file) PROG="$3"; shift 3 ;;
            *) shift ;;
          esac
        done
        POST="${URL%/}"
        POST="${POST##*/}"
        case "$POST" in
          UNICCC*) USER="bob" ;;
          UNI*) USER="alice" ;;
          *) USER="testuser" ;;
        esac
        case "$URL" in
          *RATE*)
            echo "[instagram][error] 429 Too Many Requests" >&2
            exit 1
            ;;
          *HANG*)
            while true; do sleep 0.2; done
            ;;
          *FAIL*)
            echo "[instagram][error] Connection refused - Max retries exceeded" >&2
            exit 1
            ;;
        esac
        if [ -n "$PROG" ]; then mkdir -p "$(dirname "$PROG")"; fi
        if [ "$UNIFIED" = "1" ]; then
          DIR="$DEST"
          F1="${USER}_${POST}_01.jpg"
          F2="${USER}_${POST}_02.jpg"
        else
          DIR="$DEST/$USER/$POST"
          F1="01.jpg"
          F2="02.jpg"
        fi
        if [ -n "$ARCHIVE" ] && [ -f "$DIR/$F1" ]; then
          echo "P|$USER|$POST|1|2|$F1" >> "$PROG"
          echo "P|$USER|$POST|2|2|$F2" >> "$PROG"
          echo "# $DIR/$F1"
          echo "# $DIR/$F2"
          exit 0
        fi
        if [ -f "$DIR/$F1" ] && [ -f "$DIR/$F2" ]; then
          echo "P|$USER|$POST|1|2|$F1" >> "$PROG"
          echo "P|$USER|$POST|2|2|$F2" >> "$PROG"
          echo "# $DIR/$F1"
          echo "# $DIR/$F2"
          exit 0
        fi
        mkdir -p "$DIR"
        echo "P|$USER|$POST|1|2|$F1" >> "$PROG"
        echo "P|$USER|$POST|2|2|$F2" >> "$PROG"
        sleep 0.15
        [ -f "$DIR/$F1" ] || printf 'fake-image' > "$DIR/$F1"
        [ -f "$DIR/$F2" ] || printf 'fake-image' > "$DIR/$F2"
        echo "A|$USER|$POST|1|2|$F1" >> "$PROG"
        echo "A|$USER|$POST|2|2|$F2" >> "$PROG"
        echo "$DIR/$F1"
        echo "$DIR/$F2"
        exit 0
        """
    }
}

// MARK: - Mocks

@MainActor
final class MockClipboard: ClipboardReading {
    private var text: String?
    private var count: Int

    init(text: String? = nil, changeCount: Int = 0) {
        self.text = text
        self.count = changeCount
    }

    var changeCount: Int { count }

    func readString() -> String? { text }

    func set(_ value: String) {
        text = value
        count += 1
    }

    func setTextOnly(_ value: String) {
        text = value
    }
}


enum MockPlan: Equatable {
    case success(images: Int)
    case rateLimited
    case networkFailure
    case failOnceThenSuccess(images: Int)
    case hang
}

final class MockBackend: @unchecked Sendable {
    private let lock = NSLock()
    private var plans: [String: MockPlan]
    private var attempts: [String: Int] = [:]
    private var active = 0
    private(set) var maxActive = 0
    private(set) var startOrder: [String] = []
    private(set) var cancelCount = 0

    init(plans: [String: MockPlan]) {
        self.plans = plans.reduce(into: [:]) { result, item in
            result["https://www.instagram.com/p/\(item.key)/"] = item.value
        }
    }

    func begin(url: String) -> (MockPlan, Int) {
        lock.lock(); defer { lock.unlock() }
        let attempt = (attempts[url] ?? 0) + 1
        attempts[url] = attempt
        active += 1
        maxActive = max(maxActive, active)
        startOrder.append(url)
        return (plans[url] ?? .success(images: 1), attempt)
    }

    func end() {
        lock.lock(); defer { lock.unlock() }
        active = max(0, active - 1)
    }

    func recordCancel() {
        lock.lock(); defer { lock.unlock() }
        cancelCount += 1
    }

    func setPlan(_ plan: MockPlan, for url: String) {
        lock.lock(); defer { lock.unlock() }
        plans[url] = plan
    }

    func attemptCount(for url: String) -> Int {
        lock.lock(); defer { lock.unlock() }
        return attempts[url] ?? 0
    }
}

final class MockDownloadExecutor: DownloadExecuting, @unchecked Sendable {
    private let backend: MockBackend
    private let lock = NSLock()
    private var cancelled = false

    init(backend: MockBackend) {
        self.backend = backend
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
        backend.recordCancel()
    }

    private var isCancelled: Bool {
        lock.lock(); defer { lock.unlock() }
        return cancelled
    }

    func run(
        _ request: DownloadRequest,
        onEvent: @escaping @Sendable (DownloadEvent) -> Void
    ) async -> DownloadExecutionResult {
        let (plan, attempt) = backend.begin(url: request.targetURL)
        defer { backend.end() }
        onEvent(.started)
        onEvent(.log("mock start \(request.targetURL)"))

        func snapshot(_ images: Int) -> ProgressSnapshot {
            var value = ProgressSnapshot()
            value.completedImages = images
            value.currentFile = images > 0 ? "01.jpg" : nil
            value.resolvedUsername = "testuser"
            value.relativeDirectories = images > 0 ? ["testuser/post"] : []
            value.completedRecords = images
            return value
        }

        switch plan {
        case .success(let images):
            try? await Task.sleep(nanoseconds: 150_000_000)
            if isCancelled { return .cancelled(snapshot(0)) }
            let snap = snapshot(images)
            onEvent(.progress(snap))
            return .success(snap)

        case .rateLimited:
            try? await Task.sleep(nanoseconds: 50_000_000)
            return .failed(
                DownloadFailure(category: .rateLimited, message: "Instagram 请求过于频繁（HTTP 429）。"),
                snapshot(0)
            )

        case .networkFailure:
            try? await Task.sleep(nanoseconds: 50_000_000)
            return .failed(
                DownloadFailure(category: .network, message: "网络连接失败。"),
                snapshot(0)
            )

        case .failOnceThenSuccess(let images):
            if attempt == 1 {
                return .failed(
                    DownloadFailure(category: .network, message: "网络连接失败。"),
                    snapshot(0)
                )
            }
            try? await Task.sleep(nanoseconds: 50_000_000)
            let snap = snapshot(images)
            onEvent(.progress(snap))
            return .success(snap)

        case .hang:
            while !isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000)
            }
            return .cancelled(snapshot(0))
        }
    }
}
