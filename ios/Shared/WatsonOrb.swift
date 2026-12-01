import SwiftUI

/// Watson's orb, drawn like the Mac's: a cloud of dots on a slowly turning sphere, far dots small and
/// dim, near ones bright, in a soft haze. Same numbers as the Mac (WatsonDesign.Orb, from
/// design/watson-design.json). `time` drives the motion: the app passes a running clock, widgets and the
/// Dynamic Island a fixed one (they draw still pictures).
struct WatsonOrb: View {
    var phase: WatsonPhase? = nil
    /// Seconds.
    var time: Double = 0
    /// The voice's loudness while listening (0…1): the cloud swells with it.
    var level: Double = 0

    var body: some View {
        Canvas { ctx, size in
            OrbDrawing.draw(in: &ctx, size: size, phase: phase, time: time, level: level)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

enum OrbDrawing {
    /// Points on the sphere, spread evenly (a Fibonacci lattice, as on the Mac), cached per count.
    private static var cache: [Int: [SIMD3<Double>]] = [:]
    private static let lock = NSLock()

    static func sphere(_ n: Int) -> [SIMD3<Double>] {
        lock.lock()
        defer { lock.unlock() }
        if let pts = cache[n] { return pts }
        let golden = Double.pi * (3 - 5.0.squareRoot())
        let pts = (0..<n).map { i -> SIMD3<Double> in
            let y = 1 - 2 * (Double(i) + 0.5) / Double(n)
            let r = (1 - y * y).squareRoot()
            let t = golden * Double(i)
            return SIMD3(cos(t) * r * 0.92, y * 0.92, sin(t) * r * 0.92)
        }
        cache[n] = pts
        return pts
    }

    static func spin(_ phase: WatsonPhase?) -> Double {
        switch phase {
        case .thinking, .working: return WatsonDesign.Orb.thinkingSpin
        case .listening: return WatsonDesign.Orb.listeningSpin
        case .done: return WatsonDesign.Orb.speakingSpin
        default: return WatsonDesign.Orb.idleSpin
        }
    }

    static func draw(in ctx: inout GraphicsContext, size: CGSize, phase: WatsonPhase?, time t: Double, level: Double) {
        let w = Double(min(size.width, size.height))
        guard w > 1 else { return }
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        let n = WatsonDesign.Orb.dots(for: w)
        // Breathing at rest, swelling with the voice, a gentle pulse otherwise.
        var scale = 1.0
        switch phase {
        case .listening: scale = 1 + min(1, level) * 0.2 + 0.03 * sin(t * 4)
        case .thinking, .working: scale = 1 + 0.02 * sin(t * 3)
        default: scale = 1 + WatsonDesign.Orb.breatheAmount * sin(t / WatsonDesign.Orb.breathePeriod * 2 * .pi)
        }
        let radius = w * WatsonDesign.Orb.radius * scale
        let rot = t * spin(phase)
        let tilt = WatsonDesign.Orb.tilt
        let (cy, sy, cx, sx) = (cos(rot), sin(rot), cos(tilt), sin(tilt))
        // A phase tints the haze a little (the dots keep Watson's colour, as on the Mac).
        let tint = phase.map { $0.color } ?? WatsonDesign.Orb.standard
        let hazeRect = CGRect(x: c.x - w / 2, y: c.y - w / 2, width: w, height: w)
        ctx.fill(Path(ellipseIn: hazeRect), with: .radialGradient(
            Gradient(stops: [.init(color: tint.opacity(0.22), location: 0), .init(color: tint.opacity(0.05), location: 0.55), .init(color: tint.opacity(0), location: 1)]),
            center: c, startRadius: 0, endRadius: w / 2))

        let bands = Int(WatsonDesign.Orb.depthBands)
        var paths = Array(repeating: Path(), count: bands)
        var glow = Path()
        let dot = max(0.6, w / 135)
        let swirl = phase == .thinking || phase == .working
        for p in sphere(n) {
            var x = p.x, y = p.y, z = p.z
            if swirl {
                // Each band of dots turns at its own pace: a slow drift.
                let a = 0.35 * sin(t / 0.95 + y * 2.6)
                (x, z) = (x * cos(a) - z * sin(a), x * sin(a) + z * cos(a))
            }
            // Turn around the vertical axis, then tilt towards the viewer.
            let x1 = x * cy + z * sy
            let z1 = -x * sy + z * cy
            let y2 = y * cx - z1 * sx
            let z2 = y * sx + z1 * cx
            let persp = 1 + z2 * WatsonDesign.Orb.perspective
            let px = Double(c.x) + x1 * radius * persp
            let py = Double(c.y) - y2 * radius * persp
            let d = max(0, min(0.999, (z2 + 1) / 2))
            let r = dot * (0.5 + 0.85 * d)
            paths[Int(d * Double(bands))].addEllipse(in: CGRect(x: px - r, y: py - r, width: r * 2, height: r * 2))
            if d > 0.6 { glow.addEllipse(in: CGRect(x: px - r * 2.8, y: py - r * 2.8, width: r * 5.6, height: r * 5.6)) }
        }
        ctx.blendMode = .plusLighter
        ctx.fill(glow, with: .color(WatsonDesign.Orb.dot.opacity(0.09)))
        for k in 0..<bands {
            let d = (Double(k) + 0.5) / Double(bands)
            ctx.fill(paths[k], with: .color(WatsonDesign.Orb.dot.opacity(0.22 + 0.78 * pow(d, 1.25))))
        }
    }
}

/// The orb moving on its own clock: for the app (widgets use the still `WatsonOrb`).
struct LiveOrb: View {
    var phase: WatsonPhase? = nil
    var level: Double = 0

    var body: some View {
        // At rest the dots barely move: ~15 frames a second is smooth enough and cheap.
        TimelineView(.animation(minimumInterval: phase == nil ? 1.0 / 15 : nil)) { context in
            WatsonOrb(phase: phase, time: context.date.timeIntervalSinceReferenceDate, level: level)
        }
    }
}
