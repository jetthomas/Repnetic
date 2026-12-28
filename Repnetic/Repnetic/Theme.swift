import SwiftUI

// The website's colours (gym-web/src/index.css), light and dark. They follow the phone
extension Color {
    static let page = Color(light: 0xF4F4F1, dark: 0x000000)
    static let card = Color(light: 0xFFFFFF, dark: 0x18191B)
    static let inset = Color(light: 0xFAFAF8, dark: 0x0E0F10)
    static let ink = Color(light: 0x18191B, dark: 0xF4F4F1)
    static let onInk = Color(light: 0xF4F4F1, dark: 0x18191B)
    static let quiet = Color(light: 0x64635E, dark: 0xA3A29C)
    static let cardEdge = Color(light: 0x000000, dark: 0xFFFFFF).opacity(0.1)
    static let fieldEdge = Color(light: 0x000000, dark: 0xFFFFFF, lightOpacity: 0.45, darkOpacity: 0.35)
    static let wrong = Color(light: 0xC51E21, dark: 0xFD7468)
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

    func body(content: Content) -> some View {
        let axes = [0x77676874: weight, 0x77647468: width] // 'wght' and 'wdth'
        let font = UIFont(
            descriptor: UIFontDescriptor(fontAttributes: [
                .family: "Archivo",
                UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): axes,
            ]), size: size)
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(typeSize))
        content.font(Font(UIFontMetrics.default.scaledFont(for: font, compatibleWith: traits)))
    }
}

extension View {
    func archivo(_ size: CGFloat, weight: Int = 400, width: Int = 100) -> some View {
        modifier(Archivo(size: size, weight: weight, width: width))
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
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(16, weight: 600)
            .foregroundStyle(outline ? Color.ink : Color.onInk)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(outline ? Color.clear : Color.ink, in: .capsule)
            .overlay { if outline { Capsule().strokeBorder(Color.fieldEdge) } }
            .contentShape(.capsule)
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

// A quieter button that reads as a line of text, with a finger's room round it
struct TextButton: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .archivo(15)
            .foregroundStyle(Color.ink)
            .multilineTextAlignment(.center)
            .frame(minHeight: 44)
            .contentShape(.rect)
            .opacity(!isEnabled || configuration.isPressed ? 0.5 : 1)
    }
}
