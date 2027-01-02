import SwiftUI

// A row dragged towards its start shows Delete behind it. Let go part way and it stays open; far enough, or flicked,
// and it deletes. `opened`: the one row open. VoiceOver gets Delete as an action of the row
struct SwipeToDelete: ViewModifier {
    let id: String
    @Binding var opened: String?
    let delete: () -> Void
    @Environment(\.layoutDirection) private var direction
    @State private var x: CGFloat = 0
    @State private var from: CGFloat = 0
    @State private var width: CGFloat = 1
    @State private var held = false

    private static let open: CGFloat = 88
    static func isFar(_ x: CGFloat, of width: CGFloat) -> Bool { x > width * 0.6 }

    // Where it comes to rest: where the flick is going, not where it was let go
    static func rest(_ x: CGFloat, speed: CGFloat, of width: CGFloat) -> CGFloat {
        let going = x + speed * 0.15
        return isFar(going, of: width) ? width : going > open / 2 ? open : 0
    }

    func body(content: Content) -> some View {
        content.padding(.horizontal, 16).background(Color.page).offset(x: -x)
            .background(alignment: .trailing) {
                if x > 0 {
                    Button(action: delete) {
                        Text("Delete").archivo(15, weight: 600).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.6)
                            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.plateRed).contentShape(.rect)
                    }
                    .buttonStyle(.plain).frame(width: max(Self.open, x)).accessibilityHidden(true)
                }
            }
            .clipped().onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .gesture(SidewaysPan { drag($0) })
            .sensoryFeedback(.impact(weight: .light), trigger: held && Self.isFar(x, of: width)) { $1 }
            .onChange(of: opened) { if opened != id, !held, x != 0 { withAnimation(.move) { x = 0 } } }
            .accessibilityAction(named: "Delete", delete)
            .padding(.horizontal, -16) // the red runs to the edge of the screen
    }

    private func drag(_ pan: UIPanGestureRecognizer) {
        let way: CGFloat = direction == .rightToLeft ? 1 : -1, speed = pan.velocity(in: pan.view).x * way
        switch pan.state {
        case .began:
            (from, held, opened) = (x, true, id)
        case .changed:
            let to = from + pan.translation(in: pan.view).x * way
            x = to < 0 ? to * width * 0.55 / (width - 0.55 * to) * 0.3 : to // past its place it follows less and less
        case .ended, .cancelled, .failed:
            let to = pan.state == .ended ? Self.rest(x, speed: speed, of: width) : 0
            held = false
            // It goes on at the finger's speed
            let spring = Animation.move == nil || to == x ? nil : Animation.interpolatingSpring(duration: 0.3, bounce: 0, initialVelocity: speed / (to - x))
            withAnimation(spring) { x = to }
            if to != Self.open { opened = nil }
            if to == width { delete() }
        default: break
        }
    }
}

// Only sideways: up and down still scrolls the page
private struct SidewaysPan: UIGestureRecognizerRepresentable {
    let drag: (UIPanGestureRecognizer) -> Void

    final class Sideways: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            guard let speed = (gesture as? UIPanGestureRecognizer)?.velocity(in: gesture.view) else { return false }
            return abs(speed.x) > abs(speed.y)
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Sideways { Sideways() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        pan.maximumNumberOfTouches = 1
        return pan
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) { drag(pan) }
}

// Over the floating bar for a few seconds after a delete
struct UndoBar: View {
    let text: String
    let undo: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Text(verbatim: text).archivo(15).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
            Button(action: undo) { Text("Undo").archivo(15, weight: 700).padding(.horizontal, 16).frame(minHeight: 44).contentShape(.rect) }
                .buttonStyle(.plain)
        }
        .foregroundStyle(Color.onInk).padding(.leading, 20).padding(.trailing, 8).padding(.vertical, 4)
        .background(Color.ink, in: .rect(cornerRadius: 26)).shadow(color: .black.opacity(0.35), radius: 14, y: 8)
        .frame(maxWidth: 640).padding(.horizontal, 16).padding(.bottom, 12)
    }
}
