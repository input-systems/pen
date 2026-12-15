// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "PenApple",
    platforms: [.iOS("16.4")],
    products: [.library(name: "PenApple", targets: ["PenApple"])],
    targets: [
        .target(name: "PenApple", path: "PenApple"),
        .testTarget(name: "PenAppleTests", dependencies: ["PenApple"], path: "Tests")
    ]
)
