import AppKit

let arguments = CommandLine.arguments
let output = URL(fileURLWithPath: arguments[1], isDirectory: true)
let worktree = arguments[2]
let label = arguments[3]
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)

let colors: [NSColor] = [
  NSColor(srgbRed: 0.14, green: 0.34, blue: 0.66, alpha: 1),
  NSColor(srgbRed: 0.14, green: 0.47, blue: 0.37, alpha: 1),
  NSColor(srgbRed: 0.43, green: 0.24, blue: 0.60, alpha: 1),
  NSColor(srgbRed: 0.63, green: 0.31, blue: 0.12, alpha: 1),
  NSColor(srgbRed: 0.55, green: 0.19, blue: 0.35, alpha: 1),
]
let color =
  if let seed = UInt64(worktree, radix: 16) {
    colors[Int(seed % UInt64(colors.count))]
  } else {
    NSColor(srgbRed: 0.19, green: 0.22, blue: 0.27, alpha: 1)
  }

func render(size: Int) -> Data {
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0,
    bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
  let scale = CGFloat(size) / 128
  NSGraphicsContext.current?.cgContext.scaleBy(x: scale, y: scale)

  color.setFill()
  NSBezierPath(roundedRect: NSRect(x: 8, y: 8, width: 112, height: 112), xRadius: 25, yRadius: 25)
    .fill()
  func draw(_ text: String, centerY: CGFloat, font: NSFont) {
    let attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white]
    let string = text as NSString
    let bounds = string.size(withAttributes: attributes)
    string.draw(
      at: NSPoint(x: (128 - bounds.width) / 2, y: centerY - bounds.height / 2),
      withAttributes: attributes)
  }
  if label.isEmpty {
    draw("N", centerY: 64, font: .systemFont(ofSize: 76, weight: .bold))
  } else {
    draw("N", centerY: 78, font: .systemFont(ofSize: 60, weight: .bold))
    draw(label, centerY: 34, font: .monospacedSystemFont(ofSize: 24, weight: .bold))
  }
  NSGraphicsContext.restoreGraphicsState()
  return bitmap.representation(using: .png, properties: [:])!
}

for size in [16, 32, 128, 256, 512] {
  try render(size: size).write(to: output.appendingPathComponent("icon_\(size)x\(size).png"))
  try render(size: size * 2).write(
    to: output.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
}
