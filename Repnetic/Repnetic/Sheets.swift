import SwiftUI

// Every pop-up slides up from the bottom, as the website's do on a phone. One as tall as what's in it:
struct FittedSheet<Content: View>: View {
    @ViewBuilder let content: Content
    @State private var height: CGFloat = 320

    var body: some View {
        ScrollView {
            content
                .padding(20).padding(.top, 12).frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .background { SheetHeight(height: height) }
        .presentationDetents([.height(height)]).presentationDragIndicator(.visible).presentationBackground(Color.card)
    }
}

// SwiftUI stops resizing a sheet that can open another one over it (seen on iOS 27), so its new height is set on the
// system's own sheet too
private struct SheetHeight: UIViewRepresentable {
    let height: CGFloat

    func makeUIView(context: Context) -> UIView { UIView() }
    func updateUIView(_ view: UIView, context: Context) {
        Task { // once the view is in the sheet
            var next: UIResponder? = view
            while let now = next, (now as? UIViewController)?.presentingViewController == nil { next = now.next }
            guard let sheet = (next as? UIViewController)?.sheetPresentationController else { return }
            sheet.animateChanges { sheet.detents = [.custom { [height] _ in height }] }
        }
    }
}

// One the height of the screen, with its buttons always in reach at the foot. `fits`: only as tall as what's in it
struct TallSheet<Content: View, Foot: View>: View {
    var fits = false
    @ViewBuilder let content: Content
    @ViewBuilder let foot: Foot
    @State private var height: CGFloat = 320
    @State private var footHeight: CGFloat = 76

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) { content }
                .padding(20).padding(.top, 12).frame(maxWidth: 672, alignment: .leading).frame(maxWidth: .infinity)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) { foot }
                .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: 672).frame(maxWidth: .infinity)
                .background(Color.card).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footHeight = $0 }
        }
        .scrollBounceBehavior(fits ? .basedOnSize : .automatic)
        .background { if fits { SheetHeight(height: height + footHeight) } }
        .presentationDetents(fits ? [.height(height + footHeight)] : [.large])
        .presentationDragIndicator(.visible).presentationBackground(Color.card)
    }
}

// The middle of a box, to line a button beside it up with it whatever is over or under the box
extension VerticalAlignment {
    private enum FieldBox: AlignmentID { static func defaultValue(in size: ViewDimensions) -> CGFloat { size[VerticalAlignment.center] } }
    static let fieldBox = VerticalAlignment(FieldBox.self)
}

struct SheetTitle: View {
    let text: String
    var about: LocalizedStringKey?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: text).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            if let about { Text(about).archivo(14).foregroundStyle(Color.quiet) }
        }
    }
}

// One of a few, side by side
struct Segmented<Value: Hashable>: View {
    let options: [(Value, String)]
    let picked: Value?
    let onPick: (Value) -> Void
    @Namespace private var places

    var body: some View {
        HStack(spacing: 4) {
            ForEach(options, id: \.0) { value, name in
                let on = value == picked
                Button { onPick(value) } label: {
                    Text(verbatim: name).archivo(14, weight: 600).foregroundStyle(on ? Color.onInk : Color.quiet).minimumScaleFactor(0.6)
                        .padding(4).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).matchedGeometryEffect(id: value, in: places)
                }
                .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        // One, sliding to the next picked
        .background { if let picked { RoundedRectangle(cornerRadius: 8).fill(Color.ink).matchedGeometryEffect(id: picked, in: places, isSource: false) } }
        .animation(.move, value: picked)
        .padding(4).group().dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

// A thing in a list to pick from, with a ring that fills
struct PickRow: View {
    let words: (name: String, about: String)
    let on: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 16) {
                Circle().strokeBorder(on ? Color.ink : Color.fieldEdge, lineWidth: on ? 6 : 2).frame(width: 20, height: 20)
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: words.name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                    Text(verbatim: words.about).archivo(13).foregroundStyle(Color.quiet)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 64)
            .background(on ? Color.muted : Color.inset, in: .rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(on ? Color.ink : Color.cardEdge) }
            .contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.vertical, -4).accessibilityAddTraits(on ? .isSelected : [])
        .sensoryFeedback(.selection, trigger: on)
    }
}

// How far through a few steps they are
struct StepBar: View {
    let step: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 4) {
                ForEach(1...4, id: \.self) { i in Capsule().fill(i <= step ? Color.ink : Color.muted).frame(height: 4) }
            }
            .accessibilityHidden(true)
            Text("Step \(step) of 4").archivo(13).foregroundStyle(Color.quiet)
        }
    }
}

func labelled(_ label: LocalizedStringKey, @ViewBuilder _ content: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: 8) {
        Text(label).archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
        content()
    }
}

// A narrow box for a number in a row of them. What's wrong with it goes under the row
struct NumberBox: View {
    let label: String
    let value: String
    var hint = ""
    var decimal = false
    var most = 4 // digits
    var wrong = false
    let set: (String) -> Void
    @FocusState private var focused: Bool

    var body: some View {
        let mark = Locale.current.decimalSeparator ?? "."
        CleanField(
            value: value.replacingOccurrences(of: ".", with: mark), prompt: Text(verbatim: hint).foregroundStyle(Color.quiet),
            clean: { text in
                if decimal { return cleanWeight(text)?.replacingOccurrences(of: ".", with: mark) }
                return text.count <= most && text.allSatisfy { "0123456789".contains($0) } ? text : nil
            }, set: { set($0.replacingOccurrences(of: mark, with: ".")) })
            .focused($focused).keyboardType(decimal ? .decimalPad : .numberPad).multilineTextAlignment(.center)
            .archivo(16).foregroundStyle(Color.ink).frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).onTapGesture { focused = true }
            .box(wrong: wrong, focused: focused).accessibilityLabel(label)
    }
}

// Under something that's part of Plus, for a member without it
struct PlusNote: View {
    let feature: String

    var body: some View {
        Text("\(feature) is part of Repnetic Plus.").archivo(14).foregroundStyle(Color.quiet)
    }
}

// Figures side by side, each under its name
struct Figures: View {
    let list: [(name: String, value: String)]

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ForEach(list, id: \.name) { name, value in
                if name != list.first?.name { Spacer(minLength: 0) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: name).archivo(13).foregroundStyle(Color.quiet)
                    Text(verbatim: value).archivo(28, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink).lineLimit(1).minimumScaleFactor(0.5)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: Dragging a row to its place

// As on the website (useReorder.js): held, the rows close up to their names around the finger and the others part
// where it will land. The list keeps its height, with space above the rows, so the held name stays where it was
// shortcut: the page doesn't scroll by itself at the edges, so a list longer than the screen takes two drags; add
// it if lists over some 14 exercises turn up
@Observable
final class Reorder {
    static let row: CGFloat = 48 // a row closed up to its name

    struct Held: Equatable {
        var first: Int, count: Int // the rows in the hand: one, or a superset
        var pad: CGFloat, height: CGFloat, grab: CGFloat
        var y: CGFloat // where the first of them is, from the top of the closed-up rows
        var at: Int, above: Int // where they'd land
    }

    fileprivate(set) var held: Held?
    fileprivate var height: CGFloat = 0
    fileprivate var middles: [UUID: CGFloat] = [:]

    func holds(_ i: Int) -> Bool { held.map { $0.first..<($0.first + $0.count) ~= i } ?? false }

    fileprivate func offset(_ i: Int) -> CGFloat {
        guard let held else { return 0 }
        if holds(i) { return held.y - CGFloat(held.first) * Self.row }
        let place = i < held.first ? i : i - held.count // without the held ones
        return CGFloat((place < held.above ? place : place + held.count) - i) * Self.row
    }

    fileprivate func drag(_ list: [some Linkable], _ i: Int, _ id: UUID, from start: CGFloat, to y: CGFloat) {
        let groups = list.groups
        guard let from = groups.firstIndex(where: { $0.contains(i) }) else { return }
        let mine = groups[from]
        var now = held ?? {
            let pad = max(0, (middles[id] ?? 0) - (CGFloat(i) + 0.5) * Self.row), top = CGFloat(mine.lowerBound) * Self.row
            return Held(first: mine.lowerBound, count: mine.count, pad: pad, height: height, grab: start - pad - top, y: top, at: from, above: mine.lowerBound)
        }()
        let want = y - now.grab - now.pad, inside = min(max(want, 0), CGFloat(list.count - mine.count) * Self.row), over = want - inside
        now.y = inside + over * Self.row * 0.55 / (Self.row + 0.55 * abs(over)) // past the ends it follows less and less
        (now.at, now.above) = landing(now.y / Self.row, among: groups.indices.filter { $0 != from }.map { groups[$0].count })
        if held == nil { withAnimation(.move) { held = now } } else { held = now }
    }
}

// The rows a handle moves among
struct ReorderList<Rows: View>: View {
    let reorder: Reorder
    let ids: [UUID]
    var spacing: CGFloat = 0
    var carded = false // on a card of their own while closed up
    @ViewBuilder let rows: Rows

    var body: some View {
        let held = reorder.held
        VStack(alignment: .leading, spacing: held == nil ? spacing : 0) { rows }
            .background {
                if carded, held != nil {
                    RoundedRectangle(cornerRadius: 16).fill(Color.card).overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color.cardEdge) }.padding(.vertical, -8)
                }
            }
            .padding(.top, held?.pad ?? 0).frame(height: held?.height, alignment: .top)
            .coordinateSpace(.named("rows"))
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { if reorder.held == nil { reorder.height = $0 } }
            // One added or gone under the finger, on another device: nothing moves
            .onChange(of: Set(ids)) { reorder.held = nil }
    }
}

// What a row is while one is dragged
struct ClosedRow: View {
    let name: String
    let tied: Bool // moves with the others of its superset

    var body: some View {
        HStack(spacing: 12) {
            Text(verbatim: name).archivo(17, weight: 600).foregroundStyle(Color.ink).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            if tied { Text("Superset").archivo(13).foregroundStyle(Color.quiet).fixedSize() }
        }
        .frame(height: Reorder.row)
    }
}

extension View {
    func reorderable(_ i: Int, _ reorder: Reorder) -> some View {
        let holds = reorder.holds(i), offset = reorder.offset(i)
        return frame(height: reorder.held == nil ? nil : Reorder.row, alignment: .top)
            .background {
                if holds { RoundedRectangle(cornerRadius: 12).fill(Color.muted).shadow(color: .black.opacity(0.35), radius: 12, y: 6).padding(.horizontal, 8) }
            }
            .scaleEffect(holds ? 1.03 : 1).bounces(!holds, 0.975, 1.005) // lifted, and a small bounce as it lands
            .offset(y: offset).animation(holds || reorder.held == nil ? nil : .move, value: offset)
            .zIndex(holds ? 1 : 0)
    }
}

// Three lines to drag a row by. `land`: before which of the others. `move`: from its place, one up (-1) or down (1)
struct DragHandle<Item: Linkable>: View where Item.ID == UUID {
    let item: Item
    let name: String
    let list: [Item]
    let reorder: Reorder
    let move: (Int, Int) -> Void
    let land: (Int) -> Void
    @GestureState private var isDown = false // false again however the drag ends: a phone call doesn't call onEnded

    var body: some View {
        let i = list.firstIndex { $0.id == item.id } ?? 0
        Image(systemName: "line.3.horizontal").font(.system(size: 16, weight: .medium)).foregroundStyle(Color.quiet)
            .frame(width: 44, height: 44).contentShape(.rect)
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .named("rows")).midY } action: { if reorder.held == nil { reorder.middles[item.id] = $0 } }
            .gesture(DragGesture(minimumDistance: 4, coordinateSpace: .named("rows"))
                .updating($isDown) { _, down, _ in down = true }
                .onChanged { drag in reorder.drag(list, i, item.id, from: drag.startLocation.y, to: drag.location.y) }
                .onEnded { _ in drop() })
            .onChange(of: isDown) { _, down in if !down { drop() } }
            .sensoryFeedback(.selection, trigger: reorder.holds(i) ? reorder.held?.at : nil)
            .accessibilityElement().accessibilityLabel("Move \(name)").accessibilityValue("\(i + 1) of \(list.count)")
            .accessibilityAdjustableAction { way in
                let by = way == .increment ? 1 : -1
                if list.indices.contains(i + by) { move(i, by) }
            }
    }

    private func drop() {
        guard let at = reorder.held?.at else { return }
        withAnimation(.move) {
            reorder.held = nil
            land(at)
        }
    }
}

// Saves in the background: that it's busy, and what went wrong
@MainActor @Observable
final class Saving {
    private(set) var busy = false
    var message = ""

    func run(_ work: @escaping () async throws -> Void) {
        (busy, message) = (true, "")
        Task {
            defer { busy = false }
            do { try await work() } catch { message = error.localizedDescription }
        }
    }
}

// A line in a menu. `hint`: at its end. `picked`: the one of a list that's in use
struct MenuAction {
    var label: String
    var hint: String?
    var danger = false
    var picked: Bool?
    var run: () -> Void
}

// A thing's name and what can be done with it, each a full-width row
struct MenuSheet<Facts: View>: View {
    let title: String
    let actions: [MenuAction]
    @ViewBuilder let facts: Facts
    @Environment(\.dismiss) private var dismiss
    @State private var chosen: MenuAction?

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                Text(verbatim: title).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                facts
                VStack(spacing: 8) {
                    ForEach(actions.indices, id: \.self) { i in row(actions[i]) }
                }
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
        // Once it's down, so one that opens a sheet of its own can
        .onDisappear { chosen?.run() }
    }

    private func row(_ action: MenuAction) -> some View {
        Button {
            chosen = action
            dismiss()
        } label: {
            HStack(spacing: 12) {
                Text(verbatim: action.label).archivo(16, weight: 500).foregroundStyle(action.danger ? Color.wrong : Color.ink).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if let hint = action.hint { Text(verbatim: hint).archivo(15).foregroundStyle(Color.quiet) }
                if action.picked == true { Image(systemName: "checkmark").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.ink) }
            }
            .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 48)
            .background(Color.muted, in: .rect(cornerRadius: 12))
            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(action.picked == true ? Color.ink : Color.cardEdge) }
            .contentShape(.rect)
        }
        .buttonStyle(.plain).accessibilityAddTraits(action.picked == true ? .isSelected : [])
    }
}

extension MenuSheet where Facts == EmptyView {
    init(title: String, actions: [MenuAction]) { self.init(title: title, actions: actions) { EmptyView() } }
}

// Asks first, for something that can't be undone
struct ConfirmSheet: View {
    let title, message, yes: LocalizedStringKey
    let action: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var said = false

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 0) {
                Text(title).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text(message).archivo(15).foregroundStyle(Color.quiet).padding(.top, 8).padding(.bottom, 20)
                Button(yes) { said = true; dismiss() }.buttonStyle(MainButton(red: true))
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true)).padding(.top, 8)
            }
        }
        .onDisappear { if said { action() } }
    }
}

extension View {
    func confirm(_ title: LocalizedStringKey, isPresented: Binding<Bool>, message: LocalizedStringKey, yes: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        sheet(isPresented: isPresented) { ConfirmSheet(title: title, message: message, yes: yes, action: action) }
    }
}

// A button that asks first
struct ConfirmButton: View {
    private let label, title, message, yes: LocalizedStringKey
    private let action: () -> Void
    @State private var asking = false

    init(_ label: LocalizedStringKey, title: LocalizedStringKey, body: LocalizedStringKey, yes: LocalizedStringKey, action: @escaping () -> Void) {
        (self.label, self.title, message, self.yes, self.action) = (label, title, body, yes, action)
    }

    var body: some View {
        Button(label) { asking = true }.confirm(title, isPresented: $asking, message: message, yes: yes, action: action)
    }
}

// What's picked out of a few, and a tap opens the list
struct PickButton<Value: Hashable>: View {
    let label: String
    let options: [(Value, String)]
    let picked: Value
    var boxed = false // as wide as the text boxes beside it
    let onPick: (Value) -> Void
    @State private var open = false

    var body: some View {
        let now = options.first { $0.0 == picked }?.1 ?? ""
        Button { open = true } label: {
            HStack(spacing: 8) {
                Text(verbatim: now).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                if boxed { Spacer(minLength: 0) }
                Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.quiet)
            }
            .padding(.horizontal, boxed ? 12 : 0).padding(.vertical, 8).frame(minHeight: boxed ? 48 : 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .background { if boxed { Color.clear.box(wrong: false, focused: false) } }
        .accessibilityLabel(label).accessibilityValue(now)
        .sheet(isPresented: $open) {
            MenuSheet(title: label, actions: options.map { value, name in
                MenuAction(label: name, picked: value == picked) { onPick(value) }
            })
        }
    }
}

// A box with its label over it, and under it what's wrong, as the website's (Field.jsx): the mark by the label
// is a ring while it still needs something and a tick once it's right
struct FormBox: View {
    enum Kind { case text(Int), digits(Int), decimal, places(Int), email, recovery } // the most letters or digits; a decimal with so many places

    let label: String
    let value: String
    var kind = Kind.text(100)
    var prompt = ""
    var check = Check(error: nil)
    var tried = false // the form was sent, so say it at once
    let set: (String) -> Void

    @FocusState private var focused: Bool
    @State private var touched = false
    @State private var settled = false

    var body: some View {
        let wrong = check.error.flatMap { tried || touched && (settled || !check.wait) ? $0 : nil }
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(verbatim: label).archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                Spacer(minLength: 0)
                FieldMark(error: check.error != nil, shown: wrong != nil).opacity(check.error == nil && value.isEmpty ? 0 : 1)
            }
            CleanField(value: shown(value), prompt: Text(verbatim: prompt).foregroundStyle(Color.quiet), clean: clean) {
                touched = true
                set(kept($0))
            }
            .focused($focused).keyboardType(keyboard).submitLabel(.done).autocorrectionDisabled(isNumber)
            .textInputAutocapitalization(isNumber ? .never : .sentences)
            .archivo(16).foregroundStyle(Color.ink).padding(.horizontal, 12).frame(minHeight: 48).box(wrong: wrong != nil, focused: focused)
            .contentShape(.rect).onTapGesture { focused = true }.alignmentGuide(.fieldBox) { $0[VerticalAlignment.center] }
            .settling($settled, text: value, focused: focused, error: check.error)
            .accessibilityLabel(label)
            if let wrong { Text(verbatim: wrong).archivo(13).foregroundStyle(Color.wrong) }
        }
    }

    // A decimal is kept with a point, and shown as the phone writes it
    private var mark: String { Locale.current.decimalSeparator ?? "." }
    private var isDecimal: Bool { switch kind { case .decimal, .places: true; default: false } }
    private func shown(_ text: String) -> String { isDecimal ? text.replacingOccurrences(of: ".", with: mark) : text }
    private func kept(_ text: String) -> String { isDecimal ? text.replacingOccurrences(of: mark, with: ".") : text }

    private var isNumber: Bool { if case .text = kind { false } else { true } } // or anything else iPhone shouldn't correct
    private var keyboard: UIKeyboardType {
        switch kind {
        case .text: .default
        case .digits: .numberPad
        case .decimal, .places: .decimalPad
        case .email: .emailAddress
        case .recovery: .asciiCapable
        }
    }

    private func clean(_ text: String) -> String? {
        switch kind {
        case .text(let most): String(text.prefix(most))
        case .digits(let most): text.count <= most && text.allSatisfy { "0123456789".contains($0) } ? text : nil
        case .email: String(text.prefix(256))
        case .recovery: LoginRules.cleanCode(text, recovery: true)
        case .decimal: cleanWeight(text).map(shown)
        case .places(let most): cleanWeight(text).flatMap { $0.split(separator: ".").dropFirst().first?.count ?? 0 <= most ? shown($0) : nil }
        }
    }
}
