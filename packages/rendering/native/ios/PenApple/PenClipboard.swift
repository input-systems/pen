#if canImport(UIKit)
import UIKit
import UniformTypeIdentifiers

extension PenSnapshot {
    struct Clipboard: Decodable, Sendable {
        let plain: String
        let html: String
        let content: String
    }
}

@MainActor
final class PenClipboard {
    static let general = PenClipboard(board: .general)
    private let board: UIPasteboard

    init(board: UIPasteboard) {
        self.board = board
    }

    // Contact metadata and other application props stay in this process.
    private var local: (change: Int, scope: String?, content: String)?

    var changeCount: Int { board.changeCount }

    var hasRichText: Bool {
        board.contains(pasteboardTypes: [UTType.html.identifier, UTType.rtf.identifier])
    }

    func write(_ value: PenSnapshot.Clipboard, scope: String?) {
        board.items = [[UTType.utf8PlainText.identifier: value.plain, UTType.html.identifier: Data(value.html.utf8)]]
        local = (board.changeCount, scope, value.content)
    }

    func richText(scope: String? = nil) -> [String: String]? {
        if local?.change != board.changeCount { local = nil }
        if let local, local.scope == scope {
            return ["content": local.content, "plain": board.string ?? ""]
        }
        if let data = board.data(forPasteboardType: UTType.html.identifier), data.count <= 4_000_000,
           let html = String(data: data, encoding: .utf8), !html.isEmpty {
            return ["html": html, "plain": board.string ?? ""]
        }
        if let data = board.data(forPasteboardType: UTType.rtf.identifier), data.count <= 4_000_000,
           let text = try? NSAttributedString(data: data, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil) {
            return ["html": Self.html(text), "plain": text.string]
        }
        return nil
    }

    // Apple's HTML writer uses stylesheet classes. Clipboard importers expect inline formatting.
    static func html(_ value: NSAttributedString) -> String {
        var result = ""
        value.enumerateAttributes(in: NSRange(location: 0, length: value.length)) { attributes, range, _ in
            var text = escape((value.string as NSString).substring(with: range)).replacingOccurrences(of: "\n", with: "<br>")
            let traits = (attributes[.font] as? UIFont)?.fontDescriptor.symbolicTraits ?? []
            if traits.contains(.traitBold) { text = "<strong>\(text)</strong>" }
            if traits.contains(.traitItalic) { text = "<em>\(text)</em>" }
            if let line = attributes[.underlineStyle] as? Int, line != 0 { text = "<u>\(text)</u>" }
            if let line = attributes[.strikethroughStyle] as? Int, line != 0 { text = "<s>\(text)</s>" }
            for (key, name) in [(NSAttributedString.Key.foregroundColor, "color"), (.backgroundColor, "background-color")] {
                if let color = attributes[key] as? UIColor, let hex = hex(color) {
                    text = "<span style=\"\(name): \(hex)\">\(text)</span>"
                }
            }
            if let link = attributes[.link] {
                text = "<a href=\"\(escape(String(describing: link)))\">\(text)</a>"
            }
            result += text
        }
        return result
    }

    private static func hex(_ color: UIColor) -> String? {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha), alpha > 0 else { return nil }
        let bytes = [red, green, blue].map { Int((min(1, max(0, $0)) * 255).rounded()) }
        return String(format: "#%02x%02x%02x", bytes[0], bytes[1], bytes[2])
    }

    private static func escape(_ value: String) -> String {
        value.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }
}
#endif
