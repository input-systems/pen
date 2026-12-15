#if canImport(UIKit)
import UIKit

// UIKit owns the other attributes, including transient annotations from the keyboard
let penStyleKeys: [NSAttributedString.Key] = [.font, .foregroundColor, .paragraphStyle, .underlineStyle, .strikethroughStyle]

@MainActor let penBaseStyle: [NSAttributedString.Key: Any] = [
    .font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor.label
]

extension NSTextStorage {
    /// Style each run and reset the text between runs, touching only attributes that differ.
    @MainActor func applyStyles(_ runs: [PenSnapshot.Run]) {
        var offset = 0
        for run in runs where run.start >= offset && run.end >= run.start && run.end <= length {
            setStyles(penBaseStyle, from: offset, to: run.start)
            setStyles(run.attributes, from: run.start, to: run.end)
            offset = run.end
        }
        setStyles(penBaseStyle, from: offset, to: length)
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

    @MainActor var attributes: [NSAttributedString.Key: Any] {
        let isHeading = block == "heading"
        let size = UIFont.preferredFont(forTextStyle: .body).pointSize
        let font = block == "codeBlock"
            ? UIFont.monospacedSystemFont(ofSize: size, weight: .regular)
            : UIFont.systemFont(ofSize: size + (isHeading ? max(0, 12 - CGFloat(level ?? 1) * 2) : 0))
        var traits = font.fontDescriptor.symbolicTraits
        if bold || isHeading { traits.insert(.traitBold) }
        if italic { traits.insert(.traitItalic) }
        let descriptor = font.fontDescriptor.withSymbolicTraits(traits) ?? font.fontDescriptor
        var attributes: [NSAttributedString.Key: Any] = [
            .font: UIFont(descriptor: descriptor, size: font.pointSize), .foregroundColor: UIColor.label
        ]
        if underline || link != nil { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if strikethrough { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        if link != nil { attributes[.foregroundColor] = UIColor.link }
        if marker != nil {
            let style = NSMutableParagraphStyle()
            style.headIndent = CGFloat((indent ?? 0) + 1) * 24
            style.firstLineHeadIndent = style.headIndent
            attributes[.paragraphStyle] = style
        }
        return attributes
    }
}
#endif
