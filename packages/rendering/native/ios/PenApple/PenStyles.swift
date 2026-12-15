#if canImport(UIKit)
import UIKit

// UIKit owns the other attributes, including transient annotations from the keyboard
let penStyleKeys: [NSAttributedString.Key] = [.font, .foregroundColor, .backgroundColor, .paragraphStyle, .underlineStyle, .strikethroughStyle]

extension UIColor {
    convenience init?(penHex value: String?) {
        guard let value, value.first == "#", [4, 5, 7, 9].contains(value.count) else { return nil }
        let digits = value.dropFirst()
        let hex = digits.count < 6 ? digits.map { String(repeating: $0, count: 2) }.joined() : String(digits)
        guard let rgba = UInt32(hex.count == 6 ? hex + "ff" : hex, radix: 16) else { return nil }
        self.init(red: CGFloat(rgba >> 24) / 255, green: CGFloat((rgba >> 16) & 255) / 255,
                  blue: CGFloat((rgba >> 8) & 255) / 255, alpha: CGFloat(rgba & 255) / 255)
    }
}

@MainActor struct PenStyles {
    let font: UIFont
    let color: UIColor
    let linkColor: UIColor
    let lineSpacing: CGFloat
    let paragraphSpacing: CGFloat
    let listIndent: CGFloat

    init(_ style: PenSnapshot.TextStyle?, traits: UITraitCollection) {
        let size = min(128, max(1, style?.fontSize ?? 17))
        let base = style?.fontFamily.flatMap { UIFont(name: $0, size: size) } ?? UIFont.systemFont(ofSize: size)
        font = UIFontMetrics(forTextStyle: .body).scaledFont(for: base, compatibleWith: traits)
        color = UIColor(penHex: style?.color) ?? .label
        linkColor = UIColor(penHex: style?.linkColor) ?? .link
        lineSpacing = max(0, style?.lineSpacing ?? 0)
        paragraphSpacing = max(0, style?.paragraphSpacing ?? 0)
        listIndent = max(0, style?.listIndent ?? 24)
    }
}

extension NSTextStorage {
    /// Style each run and reset the text between runs, touching only attributes that differ.
    @MainActor func applyStyles(_ runs: [PenSnapshot.Run], styles: PenStyles) {
        let base: [NSAttributedString.Key: Any] = [.font: styles.font, .foregroundColor: styles.color]
        var offset = 0
        for run in runs where run.start >= offset && run.end >= run.start && run.end <= length {
            setStyles(base, from: offset, to: run.start)
            // An empty paragraph owns its newline. The final empty block uses the view's typing attributes.
            let emptyLine = run.start == run.end && run.end < length && (string as NSString).character(at: run.end) == 10
            offset = emptyLine ? run.end + 1 : run.end
            setStyles(run.attributes(styles), from: run.start, to: offset)
        }
        setStyles(base, from: offset, to: length)
    }

    private func setStyles(_ styles: [NSAttributedString.Key: Any], from start: Int, to end: Int) {
        guard start < end else { return }
        let range = NSRange(location: start, length: end - start)
        for key in penStyleKeys {
            let desired = styles[key] as? NSObject
            enumerateAttribute(key, in: range) { current, span, _ in
                guard current as? NSObject != desired else { return }
                if let desired {
                    addAttribute(key, value: desired, range: span)
                } else {
                    removeAttribute(key, range: span)
                }
            }
        }
    }
}

extension PenSnapshot.Run {
    /// The bullet, number or quote bar drawn beside the block.
    var marker: String? {
        switch block {
        case "bulletListItem": return "•"
        case "numberedListItem": return "\(index ?? 1)."
        case "blockquote": return "▏"
        default: return nil
        }
    }

    @MainActor func attributes(_ styles: PenStyles) -> [NSAttributedString.Key: Any] {
        let isHeading = block == "heading"
        let size = styles.font.pointSize + (isHeading ? max(0, 12 - CGFloat(level ?? 1) * 2) : 0)
        let font = block == "codeBlock" || code == true
            ? UIFont.monospacedSystemFont(ofSize: size, weight: .regular)
            : styles.font.withSize(size)
        var traits = font.fontDescriptor.symbolicTraits
        if bold || isHeading { traits.insert(.traitBold) }
        if italic { traits.insert(.traitItalic) }
        let descriptor = font.fontDescriptor.withSymbolicTraits(traits) ?? font.fontDescriptor
        var attributes: [NSAttributedString.Key: Any] = [
            .font: UIFont(descriptor: descriptor, size: font.pointSize), .foregroundColor: UIColor(penHex: textColor) ?? (link == nil ? styles.color : styles.linkColor)
        ]
        if underline || link != nil { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if strikethrough { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        if let background = UIColor(penHex: backgroundColor) { attributes[.backgroundColor] = background }
        if marker != nil || textAlignment != nil || styles.lineSpacing > 0 || styles.paragraphSpacing > 0 {
            let style = NSMutableParagraphStyle()
            switch textAlignment {
            case "center": style.alignment = .center
            case "right": style.alignment = .right
            case "left": style.alignment = .left
            case "justify": style.alignment = .justified
            default: style.alignment = .natural
            }
            style.lineSpacing = styles.lineSpacing
            style.paragraphSpacing = styles.paragraphSpacing
            style.headIndent = marker == nil ? 0 : CGFloat((indent ?? 0) + 1) * styles.listIndent
            style.firstLineHeadIndent = style.headIndent
            attributes[.paragraphStyle] = style
        }
        return attributes
    }
}
#endif
