import SwiftUI

/// Watson's orb: a glassy sphere in the colours of the app icon, tinted by what Watson is doing.
/// Static (widgets and the Dynamic Island draw snapshots); the app adds motion around it.
struct WatsonOrb: View {
    var phase: WatsonPhase? = nil

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            ZStack {
                // The glow behind it, in the phase's colour.
                Circle()
                    .fill(RadialGradient(colors: [(phase?.color ?? .purple).opacity(0.55), .clear],
                                         center: .center, startRadius: d * 0.2, endRadius: d * 0.62))
                    .frame(width: d * 1.25, height: d * 1.25)
                // The sphere: blue low left, pink high right, a pale centre (like the icon).
                Circle()
                    .fill(AngularGradient(colors: [
                        Color(red: 0.16, green: 0.55, blue: 1.0),
                        Color(red: 0.62, green: 0.50, blue: 1.0),
                        Color(red: 1.0, green: 0.38, blue: 0.62),
                        Color(red: 0.88, green: 0.62, blue: 1.0),
                        Color(red: 0.16, green: 0.55, blue: 1.0),
                    ], center: .center, angle: .degrees(120)))
                    .overlay(
                        Circle().fill(RadialGradient(colors: [.white.opacity(0.85), .white.opacity(0.0)],
                                                     center: UnitPoint(x: 0.45, y: 0.45), startRadius: 0, endRadius: d * 0.42))
                    )
                    .overlay(
                        // The phase tints the whole sphere a little.
                        Circle().fill((phase?.color ?? .clear).opacity(phase == nil ? 0 : 0.28)).blendMode(.plusLighter)
                    )
                    .overlay(
                        // A glassy rim: light on top, darker underneath.
                        Circle().strokeBorder(LinearGradient(colors: [.white.opacity(0.55), .black.opacity(0.35)],
                                                             startPoint: .top, endPoint: .bottom), lineWidth: max(0.5, d * 0.025))
                    )
                    .frame(width: d, height: d)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
