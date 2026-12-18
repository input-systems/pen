#if canImport(UIKit)
import UIKit

private enum MarkerLayout {
    static let width: CGFloat = 30
    static let gap: CGFloat = 6
    static let extraHeight: CGFloat = 3
}

/// Bullets, numbering and peer cursors, drawn outside the editable UTF-16 string.
final class PenDecorations: CALayer {
    @MainActor func draw(_ snapshot: PenSnapshot, styles: PenStyles, in view: UITextView, placeholderX: CGFloat?) {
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
            label.fontSize = styles.font.pointSize
            label.foregroundColor = UIColor.secondaryLabel.resolvedColor(with: view.traitCollection).cgColor
            label.contentsScale = view.traitCollection.displayScale
            label.alignmentMode = .right
            let textStart = min(caret.minX, placeholderX ?? caret.minX)
            label.frame = CGRect(
                x: textStart - MarkerLayout.gap - MarkerLayout.width,
                y: caret.minY,
                width: MarkerLayout.width,
                height: caret.height + MarkerLayout.extraHeight
            )
            addSublayer(label)
        }
        for cursor in snapshot.cursors {
            guard let start = view.position(from: view.beginningOfDocument, offset: cursor.start),
                  let end = view.position(from: view.beginningOfDocument, offset: cursor.end),
                  let range = view.textRange(from: start, to: end) else { continue }
            let tint = cursor.tint.resolvedColor(with: view.traitCollection)
            let caret = CALayer()
            caret.frame = view.caretRect(for: end)
            caret.backgroundColor = tint.cgColor
            addSublayer(caret)
            guard cursor.start != cursor.end else { continue }
            for rect in view.selectionRects(for: range) {
                let highlight = CALayer()
                highlight.frame = rect.rect
                highlight.backgroundColor = tint.withAlphaComponent(0.18).cgColor
                addSublayer(highlight)
            }
        }
    }
}

private extension PenSnapshot.Cursor {
    @MainActor var tint: UIColor {
        UIColor(penHex: color) ?? .systemBlue
    }
}
#endif
