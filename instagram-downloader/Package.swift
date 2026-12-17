// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "InstagramDownloader",
    platforms: [
        .macOS(.v15)
    ],
    products: [
        .executable(name: "InstagramDownloader", targets: ["InstagramDownloader"]),
        .executable(name: "InstagramDownloaderSelfTest", targets: ["InstagramDownloaderSelfTest"])
    ],
    targets: [
        .target(
            name: "InstagramDownloaderCore"
        ),
        .executableTarget(
            name: "InstagramDownloader",
            dependencies: ["InstagramDownloaderCore"]
        ),
        .executableTarget(
            name: "InstagramDownloaderSelfTest",
            dependencies: ["InstagramDownloaderCore"]
        )
    ],
    swiftLanguageModes: [.v5]
)
