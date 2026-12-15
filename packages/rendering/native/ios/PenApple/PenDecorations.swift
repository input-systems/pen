#if canImport(UIKit)
import UIKit

/// Bullets, numbering and peer cursors, drawn outside the editable UTF-16 string.
final class PenDecorations: CALayer {
    @MainActor func draw(_ snapshot: PenSnapshot, in view: UITextView) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        sublayers = nil
        let text = snapshot.text as NSString
        for run in snapshot.runs {
            guard let marker = run.marker, run.start >= 0, run.start <= text.length,
                  run.start == 0 || text.character(at: run.start - 1) == 10,
                  let position = view.position(from: view.beginningOfDocument, offset: run.start) else { continue }
            let caret = view.caretRect(for: position)
            let label = CATextLayer()
            label.string = marker
            label.fontSize = UIFont.preferredFont(forTextStyle: .body).pointSize
            label.foregroundColor = UIColor.secondaryLabel.cgColor
            label.contentsScale = view.traitCollection.displayScale
            label.alignmentMode = .right
            label.frame = CGRect(x: caret.minX - 36, y: caret.minY, width: 30, height: caret.height + 3)
            addSublayer(label)
        }
        for cursor in snapshot.cursors {
            guard let start = view.position(from: view.beginningOfDocument, offset: cursor.start),
                  let end = view.position(from: view.beginningOfDocument, offset: cursor.end),
                  let range = view.textRange(from: start, to: end) else { continue }
            let caret = CALayer()
            caret.frame = view.caretRect(for: end)
            caret.backgroundColor = cursor.tint.cgColor
            addSublayer(caret)
            guard cursor.start != cursor.end else { continue }
            for rect in view.selectionRects(for: range) {
                let highlight = CALayer()
                highlight.frame = rect.rect
                highlight.backgroundColor = cursor.tint.withAlphaComponent(0.18).cgColor
                addSublayer(highlight)
            }
        }
    }
}

private extension PenSnapshot.Cursor {
    @MainActor var tint: UIColor {
        guard color.count == 7, color.first == "#", let rgb = UInt32(color.dropFirst(), radix: 16) else {
            return .systemBlue
        }
        return UIColor(red: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                       blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }
}
#endif
