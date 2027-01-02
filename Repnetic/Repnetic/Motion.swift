import SwiftUI

// How things move: a spring that settles without a bounce and, on another tap, turns round from where it is.
// With the phone's Reduce Motion on they change at once
extension Animation {
    static var move: Animation? { UIAccessibility.isReduceMotionEnabled ? nil : .smooth(duration: 0.3) }
    // Past its place by a little and back, for a notice that comes up
    static var bounce: Animation? { UIAccessibility.isReduceMotionEnabled ? nil : .spring(duration: 0.42, bounce: 0.35) }
    static var fill: Animation? { UIAccessibility.isReduceMotionEnabled ? nil : .timingCurve(0.3, 0.1, 0.2, 1, duration: 0.6) }
}

// Presses in to `first`, swells to `second` and settles, each time `on` turns true
private struct Bounces: ViewModifier {
    let on: Bool
    let first: CGFloat, second: CGFloat
    @State private var times = 0

    func body(content: Content) -> some View {
        content
            .keyframeAnimator(initialValue: 1, trigger: times) { $0.scaleEffect($1) } keyframes: { _ in
                CubicKeyframe(first, duration: 0.06)
                CubicKeyframe(second, duration: 0.14)
                CubicKeyframe(1, duration: 0.18)
            }
            .onChange(of: on) { if on, !UIAccessibility.isReduceMotionEnabled { times += 1 } }
    }
}

// Rings and bars fill from nothing the first time there's something to show on `tab` after the app opens. Later
// only their changes move
private struct FillsOnce: ViewModifier {
    private static var seen: Set<AppTab> = []
    let tab: AppTab
    let ready: Bool
    @State private var filled: Double

    init(tab: AppTab, ready: Bool) {
        (self.tab, self.ready) = (tab, ready)
        _filled = State(initialValue: Self.seen.contains(tab) ? 1 : 0)
    }

    func body(content: Content) -> some View {
        content.environment(\.filled, filled).onChange(of: ready, initial: true) {
            guard ready else { return }
            Self.seen.insert(tab)
            withAnimation(.fill) { filled = 1 }
        }
    }
}

extension EnvironmentValues {
    @Entry var filled = 1.0 // how much of its part a ring or bar draws
}

extension View {
    func bounces(_ on: Bool, _ first: CGFloat = 0.8, _ second: CGFloat = 1.14) -> some View { modifier(Bounces(on: on, first: first, second: second)) }
    func fillsOnce(_ tab: AppTab, when ready: Bool) -> some View { modifier(FillsOnce(tab: tab, ready: ready)) }
}
