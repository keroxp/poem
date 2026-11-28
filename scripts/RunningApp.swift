import AppKit

let arguments = CommandLine.arguments
let action = arguments[1]
let bundleURL = URL(fileURLWithPath: arguments[2], isDirectory: true)
  .resolvingSymlinksInPath().standardizedFileURL
let identifier = arguments[3]
let matches = NSRunningApplication.runningApplications(withBundleIdentifier: identifier).filter {
  $0.bundleURL?.resolvingSymlinksInPath().standardizedFileURL == bundleURL
}

if action == "check" {
  if matches.contains(where: { !$0.isTerminated }) { print("running") }
} else if action == "activate" {
  if let app = matches.first, !app.isTerminated {
    _ = app.activate()
    print("activated")
  }
} else if action == "quit", !matches.isEmpty {
  for app in matches where !app.isTerminated { _ = app.terminate() }
  let deadline = Date().addingTimeInterval(10)
  while matches.contains(where: { !$0.isTerminated }), Date() < deadline {
    RunLoop.current.run(until: min(deadline, Date().addingTimeInterval(0.1)))
  }
  if matches.contains(where: { !$0.isTerminated }) {
    FileHandle.standardError.write(Data("The current worktree app did not quit.\n".utf8))
    exit(1)
  }
}
