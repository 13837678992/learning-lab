#!/usr/bin/env swift
import AppKit

let outputPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon-1024.png"
let size = 1024
guard let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
) else {
    fputs("Could not create bitmap\n", stderr)
    exit(1)
}
rep.size = NSSize(width: size, height: size)
NSGraphicsContext.saveGraphicsState()
guard let context = NSGraphicsContext(bitmapImageRep: rep) else {
    fputs("Could not create graphics context\n", stderr)
    exit(1)
}
NSGraphicsContext.current = context

let canvas = NSRect(x: 0, y: 0, width: size, height: size)
NSColor.clear.setFill()
canvas.fill()

let inset: CGFloat = 44
let tile = NSRect(x: inset, y: inset, width: CGFloat(size) - inset * 2, height: CGFloat(size) - inset * 2)
let tilePath = NSBezierPath(roundedRect: tile, xRadius: 228, yRadius: 228)
let gradient = NSGradient(colors: [
    NSColor(red: 0.55, green: 0.22, blue: 0.92, alpha: 1),
    NSColor(red: 0.91, green: 0.27, blue: 0.54, alpha: 1),
    NSColor(red: 0.98, green: 0.55, blue: 0.26, alpha: 1)
])!
gradient.draw(in: tilePath, angle: -52)

// Soft top highlight
let highlight = NSBezierPath(roundedRect: NSRect(x: inset + 20, y: 650, width: CGFloat(size) - (inset + 20) * 2, height: 280), xRadius: 170, yRadius: 170)
NSColor.white.withAlphaComponent(0.10).setFill()
highlight.fill()

let white = NSColor.white
let ink = NSColor(red: 0.55, green: 0.20, blue: 0.86, alpha: 1)

// Camera body
let body = NSBezierPath(roundedRect: NSRect(x: 238, y: 400, width: 460, height: 330), xRadius: 92, yRadius: 92)
body.lineWidth = 34
body.lineCapStyle = .round
body.lineJoinStyle = .round
white.setStroke()
body.stroke()

// Viewfinder bump
let bump = NSBezierPath(roundedRect: NSRect(x: 402, y: 700, width: 170, height: 86), xRadius: 30, yRadius: 30)
bump.lineWidth = 32
bump.stroke()

// Lens
let lens = NSBezierPath(ovalIn: NSRect(x: 390, y: 476, width: 210, height: 210))
lens.lineWidth = 34
lens.stroke()
NSColor.white.withAlphaComponent(0.18).setFill()
lens.fill()

// Flash dot
let flash = NSBezierPath(ovalIn: NSRect(x: 612, y: 640, width: 38, height: 38))
white.setFill()
flash.fill()

// Download badge
let badgeCenter = NSPoint(x: 742, y: 292)
let badgeRadius: CGFloat = 148
let badge = NSBezierPath(ovalIn: NSRect(
    x: badgeCenter.x - badgeRadius,
    y: badgeCenter.y - badgeRadius,
    width: badgeRadius * 2,
    height: badgeRadius * 2
))
white.setFill()
badge.fill()

// Arrow + tray inside badge
let arrow = NSBezierPath()
arrow.lineWidth = 26
arrow.lineCapStyle = .round
arrow.lineJoinStyle = .round
arrow.move(to: NSPoint(x: 742, y: 368))
arrow.line(to: NSPoint(x: 742, y: 246))
ink.setStroke()
arrow.stroke()

let head = NSBezierPath()
head.lineWidth = 26
head.lineCapStyle = .round
head.lineJoinStyle = .round
head.move(to: NSPoint(x: 690, y: 298))
head.line(to: NSPoint(x: 742, y: 246))
head.line(to: NSPoint(x: 794, y: 298))
head.stroke()

let tray = NSBezierPath()
tray.lineWidth = 24
tray.lineCapStyle = .round
tray.lineJoinStyle = .round
tray.move(to: NSPoint(x: 672, y: 232))
tray.line(to: NSPoint(x: 672, y: 208))
tray.line(to: NSPoint(x: 812, y: 208))
tray.line(to: NSPoint(x: 812, y: 232))
tray.stroke()

NSGraphicsContext.restoreGraphicsState()

guard let png = rep.representation(using: .png, properties: [:]) else {
    fputs("Could not encode PNG\n", stderr)
    exit(1)
}
try png.write(to: URL(fileURLWithPath: outputPath))
print("Wrote \(outputPath)")
