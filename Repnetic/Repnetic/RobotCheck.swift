import SwiftUI
import WebKit

// Cloudflare's robot check, which the API wants with every log in. Cloudflare only makes it for web pages,
// so this one box is a web page, and nothing else in the app is. It stays out of sight unless
// Cloudflare wants a tap
@Observable
final class RobotCheck: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private var token = ""
    private(set) var asking = false
    private var failed = false // its script didn't load
    @ObservationIgnored fileprivate lazy var web = makeWeb()

    // The token to send. It works once, so the next try gets a new one
    func take() throws -> String {
        if failed {
            load()
            throw ApiError(message: String(localized: "Couldn't connect. Check your internet and try again."))
        }
        guard !token.isEmpty else {
            throw ApiError(message: asking
                ? String(localized: "Tick the box below to show you're not a robot.")
                : String(localized: "Checking you're not a robot. Try again in a moment."))
        }
        defer {
            token = ""
            asking = false
            web.evaluateJavaScript("turnstile.reset()")
        }
        return token
    }

    // The same, giving Cloudflare a moment to make one first
    func next() async throws -> String {
        for _ in 0..<50 where token.isEmpty && !asking && !failed { try await Task.sleep(for: .milliseconds(200)) }
        return try take()
    }

    func load() {
        token = ""
        asking = false
        failed = false
        // The site's address, as Cloudflare checks which site the key is used on
        web.loadHTMLString(Self.page, baseURL: Config.site)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String], body.count == 2 else { return }
        switch body[0] {
        case "token": token = body[1]
        case "asking": asking = true
        case "failed": failed = true
        default: break
        }
    }

    // The phone stops web pages to free memory; without this the check would never finish
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }

    private func makeWeb() -> WKWebView {
        let web = WKWebView()
        web.configuration.userContentController.add(WeakHandler(self), name: "check")
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        return web
    }

    private static let page = """
        <!doctype html>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>:root { color-scheme: light dark } body { margin: 0; background: transparent }</style>
        <div id="box"></div>
        <script>
          const say = (what, value = '') => webkit.messageHandlers.check.postMessage([what, value]);
          // Cloudflare's script calls it by name, so it can't be a const
          function ready() {
            turnstile.render('#box', {
              sitekey: '\(Config.siteKey)',
              size: 'flexible',
              appearance: 'interaction-only',
              'before-interactive-callback': () => say('asking'),
              callback: (token) => say('token', token),
              'expired-callback': () => say('token'),
              'error-callback': () => say('token'),
            });
          }
        </script>
        <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready"
          onerror="say('failed')"></script>
        """
}

// The web view keeps its handler for good, which would keep the check alive after its screen has gone
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var handler: RobotCheck?
    init(_ handler: RobotCheck) { self.handler = handler }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        handler?.userContentController(controller, didReceive: message)
    }
}

struct RobotCheckBox: View {
    let check: RobotCheck

    var body: some View {
        WebBox(web: check.web)
            // Always there, as a page that isn't on screen doesn't run
            .frame(height: check.asking ? 65 : 1)
            .opacity(check.asking ? 1 : 0.01)
            .accessibilityHidden(!check.asking)
            .task { check.load() }
    }
}

private struct WebBox: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
