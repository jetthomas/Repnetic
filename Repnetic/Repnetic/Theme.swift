import SwiftUI

// The website's colours (gym-web/src/index.css), light and dark. They follow the phone
extension Color {
    static let page = Color(light: 0xF4F4F1, dark: 0x000000)
    static let card = Color(light: 0xFFFFFF, dark: 0x18191B)
    static let hero = Color(light: 0xFFFFFF, dark: 0x202124)
    static let inset = Color(light: 0xFAFAF8, dark: 0x0E0F10)
    static let ink = Color(light: 0x18191B, dark: 0xF4F4F1)
    static let onInk = Color(light: 0xF4F4F1, dark: 0x18191B)
    static let quiet = Color(light: 0x64635E, dark: 0xA3A29C).strong(Color(light: 0x4A4945, dark: 0xC9C8C2))
    static let cardEdge = Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.1, darkOpacity: 0.1)
        .strong(Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.3, darkOpacity: 0.3))
    static let fieldEdge = Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.45, darkOpacity: 0.35)
    static let wrong = Color(light: 0xC51E21, dark: 0xFD7468)
    static let right = Color(light: 0x007F35, dark: 0x56D57B)
    static let muted = Color(light: 0xE8E8E4, dark: 0x2A2C2F)
    static let redText = Color(light: 0xB0241F, dark: 0xFF8A84)
    static let plateRed = Color(light: 0xD9302B, dark: 0xD9302B)
    static let plateBlue = Color(light: 0x2560C8, dark: 0x5B8FEA)
    static let plateYellow = Color(light: 0x8A6A00, dark: 0xF0C419)
    static let plateGreen = Color(light: 0x23824A, dark: 0x2E9D57)

    init(light: UInt32, dark: UInt32, lightOpacity: Double = 1, darkOpacity: Double = 1) {
        self.init(uiColor: UIColor { traits in
            let (hex, opacity) = traits.userInterfaceStyle == .dark ? (dark, darkOpacity) : (light, lightOpacity)
            return UIColor(
                red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255,
                blue: Double(hex & 0xFF) / 255, alpha: opacity)
        })
    }

    // What it is while the phone's Increase Contrast is on
    func strong(_ other: Color) -> Color {
        let (usual, strong) = (UIColor(self), UIColor(other))
        return Color(uiColor: UIColor { ($0.accessibilityContrast == .high ? strong : usual).resolvedColor(with: $0) })
    }
}

// Archivo, the website's font: one file holding every weight and width
struct Archivo: ViewModifier {
    @Environment(\.dynamicTypeSize) private var typeSize // read so the text grows with the phone's setting
    let size: CGFloat
    let weight: Int
    let width: Int

    static func register() {
        guard let url = Bundle.main.url(forResource: "Archivo", withExtension: "ttf") else { return }
        CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }

    func body(content: Content) -> some View { content.font(Self.font(size, weight, width, typeSize)) }

    static func font(_ size: CGFloat, _ weight: Int, _ width: Int, _ typeSize: DynamicTypeSize) -> Font {
        let axes = [0x77676874: weight, 0x77647468: width] // 'wght' and 'wdth'
        let font = UIFont(
            descriptor: UIFontDescriptor(fontAttributes: [
                .family: "Archivo",
                UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): axes,
            ]), size: size)
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(typeSize))
        return Font(UIFontMetrics.default.scaledFont(for: font, compatibleWith: traits))
    }
}

extension View {
    // A card
    func panel() -> some View {
        background(Color.card, in: .rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color.cardEdge).allowsHitTesting(false) }
    }

    // The one card that stands out on a page
    func hero() -> some View {
        background(Color.hero, in: .rect(cornerRadius: 16))
            .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.1, darkOpacity: 0.15)).allowsHitTesting(false) }
            .compositingGroup().shadow(color: Color(light: 0x000000, dark: 0x000000, lightOpacity: 0.08, darkOpacity: 0), radius: 15, y: 10)
    }

    // The box round something typed in
    func box(wrong: Bool, focused: Bool) -> some View {
        background(Color.inset, in: .rect(cornerRadius: 8)).overlay {
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(wrong ? Color.wrong : focused ? Color.ink : Color.fieldEdge, lineWidth: focused ? 2 : 1)
                .allowsHitTesting(false)
        }
    }

    func archivo(_ size: CGFloat, weight: Int = 400, width: Int = 100) -> some View {
        modifier(Archivo(size: size, weight: weight, width: width))
    }
}

// The small mark at the end of a box's label, as the website's (FieldMark.jsx): a ring while the box still
// needs something, a tick once it's right, a ! while its error shows. VoiceOver gets the error itself instead
struct FieldMark: View {
    let error: Bool
    let shown: Bool

    var body: some View {
        let wrong = error && shown
        ZStack {
            Circle().fill(error ? Color.clear : Color.right)
            Circle().strokeBorder(wrong ? Color.wrong : error ? Color.fieldEdge : Color.right, lineWidth: 1.5)
            if !error || wrong {
                Image(systemName: wrong ? "exclamationmark" : "checkmark")
                    .font(.system(size: 10, weight: .heavy)).foregroundStyle(wrong ? Color.wrong : Color.card)
            }
        }
        .frame(width: 18, height: 18)
        .animation(.easeOut(duration: 0.15), value: [error, wrong])
        .accessibilityHidden(true)
    }
}

// Sets `settled` a second after the last key, or on leaving the box: when an error that more typing could fix
// is worth showing, as on the website (useFieldError.js). VoiceOver then reads it out
private struct Settling: ViewModifier {
    let text: String
    let focused: Bool
    let error: String?
    @Binding var settled: Bool
    @State private var typed = false
    @State private var timer: Task<Void, Never>?

    func body(content: Content) -> some View {
        content
            .onChange(of: text) {
                typed = true
                settled = false
                timer?.cancel()
                timer = Task {
                    try? await Task.sleep(for: .seconds(1))
                    if !Task.isCancelled { settled = true }
                }
            }
            .onChange(of: focused) { if !focused, typed { settled = true } }
            .onChange(of: settled) {
                if settled, let error { AccessibilityNotification.Announcement(error).post() }
            }
    }
}

extension View {
    func settling(_ settled: Binding<Bool>, text: String, focused: Bool, error: String?) -> some View {
        modifier(Settling(text: text, focused: focused, error: error, settled: settled))
    }
}

// A box that only takes some text. It keeps its own copy: iPhone doesn't redraw a box when the text put
// back is the text it already had, so what was refused would stay on screen
struct CleanField: View {
    let value: String
    var prompt: Text?
    var axis = Axis.horizontal
    let clean: (String) -> String? // nil: refuse it
    let set: (String) -> Void
    @State private var text = ""
    @FocusState private var typing: Bool

    var body: some View {
        TextField("", text: $text, prompt: prompt, axis: axis)
            .focused($typing)
            // Not while typing: what comes back is then a letter or two behind
            .onChange(of: value, initial: true) { if !typing, text != value { text = value } }
            .onChange(of: typing) { if !typing, text != value { text = value } }
            .onChange(of: text) { before, _ in
                let kept = clean(text) ?? before
                if kept != value { set(kept) }
                if kept != text { text = kept }
            }
    }
}

// The logo and name
struct Brand: View {
    var body: some View {
        HStack(spacing: 12) {
            Image(.logo).resizable().frame(width: 36, height: 36).accessibilityHidden(true)
            Text(verbatim: "Repnetic").archivo(16, weight: 800).foregroundStyle(Color.ink)
        }
    }
}

// The main button of a form, or an outline of the same size for one beside it
struct MainButton: ButtonStyle {
    var outline = false
    var red = false // starts a workout, or does what can't be undone
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(16, weight: 600)
            .foregroundStyle(red ? Color.white : outline ? Color.ink : Color.onInk)
            .multilineTextAlignment(.center).padding(.horizontal, 16).padding(.vertical, 8) // for two lines at a large text size
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(red ? Color.plateRed : outline ? Color.clear : Color.ink, in: .capsule)
            .overlay { if outline { Capsule().strokeBorder(Color.fieldEdge) } }
            .contentShape(.capsule)
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

// A quieter button that reads as a line of text, with a finger's room round it
struct TextButton: ButtonStyle {
    var quiet = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(15, weight: quiet ? 500 : 400)
            .foregroundStyle(quiet ? Color.quiet : Color.ink)
            .multilineTextAlignment(.center)
            .frame(minHeight: 44)
            .contentShape(.rect)
            .opacity(!isEnabled || configuration.isPressed ? 0.5 : 1)
    }
}

// A smaller button beside or inside something: red for starting, tinted in a list, else an outline
struct PillButton: ButtonStyle {
    enum Look { case red, tint, outline }
    var look = Look.outline
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(15, weight: 600)
            .foregroundStyle(look == .red ? Color.white : look == .tint ? Color.redText : Color.ink)
            .multilineTextAlignment(.center).padding(.horizontal, 20).padding(.vertical, 6).frame(minHeight: 44)
            .background(look == .red ? Color.plateRed : look == .tint ? Color.plateRed.opacity(0.16) : Color.clear, in: .capsule)
            .overlay { if look == .outline { Capsule().strokeBorder(Color.fieldEdge) } }
            .contentShape(.capsule)
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

// Adds one more to a list over it, so a tap moves it down
struct DashedButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(14, weight: 500).foregroundStyle(Color.quiet).frame(maxWidth: .infinity, minHeight: 44)
            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Color.fieldEdge, style: .init(lineWidth: 1, dash: [4])) }
            .contentShape(.rect)
            .opacity(configuration.isPressed ? 0.5 : 1)
            // iOS animates letting go, which would catch the move too and slide it through the row just added
            .transaction { $0.animation = nil }
    }
}

// The four plate colours over the form's title
struct PlateDots: View {
    var body: some View {
        HStack(spacing: 8) {
            Circle().fill(Color.plateRed).frame(width: 28)
            Circle().fill(Color.plateBlue).frame(width: 24)
            Circle().fill(Color.plateYellow).frame(width: 20)
            Circle().fill(Color.plateGreen).frame(width: 16)
        }
        .frame(height: 28)
        .accessibilityHidden(true)
    }
}
