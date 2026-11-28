// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "Narrative",
  platforms: [.macOS(.v26)],
  products: [.executable(name: "Narrative", targets: ["Narrative"])],
  targets: [
    .executableTarget(name: "Narrative"),
    .testTarget(name: "NarrativeTests", dependencies: ["Narrative"]),
  ]
)
