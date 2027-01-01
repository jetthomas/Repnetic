import AVFoundation
import SwiftUI
import Vision
import VisionKit

// Plus: reads a food packet's barcode with the camera and looks it up. The iPhone's own scanner does the reading
struct Scanner: View {
    private static let isSupported = DataScannerViewController.isSupported // not in the simulator

    let onDone: (Food?) -> Void // nil: closed, to type it in
    @Environment(Calories.self) private var calories
    @State private var allowed: Bool?
    @State private var code: String? // being looked up
    @State private var missing: String? // one the food database doesn't have
    @State private var message = ""

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if allowed == true { Camera(paused: code != nil || missing != nil, onCode: lookUp).ignoresSafeArea() }
            RoundedRectangle(cornerRadius: 20).strokeBorder(.white.opacity(0.9), lineWidth: 3).frame(maxWidth: 300, maxHeight: 180).padding(32).accessibilityHidden(true)
            VStack(spacing: 16) {
                HStack {
                    Text("Scan a barcode").archivo(22, weight: 700, width: 75).foregroundStyle(.white).accessibilityAddTraits(.isHeader)
                    Spacer()
                    Button { onDone(nil) } label: {
                        Image(systemName: "xmark").font(.system(size: 16, weight: .semibold)).foregroundStyle(.white).frame(width: 44, height: 44).background(.black.opacity(0.5), in: .circle)
                    }
                    .accessibilityLabel("Close the scanner")
                }
                Spacer()
                if let missing { noMatch(missing) } else {
                    Text(verbatim: status).archivo(16).foregroundStyle(.white).multilineTextAlignment(.center)
                        .padding(.horizontal, 20).padding(.vertical, 12).background(.black.opacity(0.6), in: .rect(cornerRadius: 16))
                    Button("Type it in instead") { onDone(nil) }.archivo(16, weight: 600).foregroundStyle(.white).frame(minHeight: 44)
                }
            }
            .padding(16)
        }
        .sensoryFeedback(.success, trigger: code) { $1 != nil }
        .task { if Self.isSupported { allowed = await AVCaptureDevice.requestAccess(for: .video) } }
    }

    private var status: String {
        if !Self.isSupported { return String(localized: "This phone can't scan barcodes. Type the food in instead.") }
        if allowed == false { return String(localized: "Allow camera access in Settings, or type the food in.") }
        if !message.isEmpty { return message }
        return code == nil ? String(localized: "Line the barcode up inside the box") : String(localized: "Looking it up…")
    }

    private func noMatch(_ missing: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("No match for this barcode").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            Text("Barcode \(missing) isn't in the food database yet. Type it in once and turn on Save to My foods, and it's there next time.")
                .archivo(15).foregroundStyle(Color.quiet).padding(.bottom, 12)
            Button("Type it in") { onDone(nil) }.buttonStyle(MainButton())
            Button("Scan again") { self.missing = nil }.buttonStyle(MainButton(outline: true))
        }
        .padding(20).panel()
    }

    private func lookUp(_ found: String) {
        guard code == nil, missing == nil else { return }
        code = found
        message = ""
        Task {
            defer { code = nil }
            do {
                if let food = try await calories.lookUp(barcode: found) { onDone(food) } else { missing = found }
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

private struct Camera: UIViewControllerRepresentable {
    let paused: Bool
    let onCode: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        // The barcodes on food packets. An American UPC-A is read as an EAN-13 with a 0 in front
        let camera = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.ean13, .ean8, .upce])], isHighlightingEnabled: true)
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: DataScannerViewController, context: Context) {
        context.coordinator.onCode = onCode
        if paused { camera.stopScanning() } else { try? camera.startScanning() }
    }

    static func dismantleUIViewController(_ camera: DataScannerViewController, coordinator: Coordinator) { camera.stopScanning() }

    func makeCoordinator() -> Coordinator { Coordinator(onCode) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var onCode: (String) -> Void

        init(_ onCode: @escaping (String) -> Void) { self.onCode = onCode }

        func dataScanner(_ scanner: DataScannerViewController, didAdd added: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let barcode) in added {
                if let code = barcode.payloadStringValue { return onCode(code) }
            }
        }
    }
}
