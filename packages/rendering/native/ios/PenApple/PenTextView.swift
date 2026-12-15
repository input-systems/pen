#if canImport(UIKit)
import UIKit

/// A UITextView that displays Pen snapshots and sends its input back to Pen.
public final class PenTextView: UITextView, UITextViewDelegate {
    /// Edits, selections and history requests as the surface's `NativeInput`, sharing one sequence.
    public var onInput: (([String: Any]) -> Void)?
    public var onRendered: ((Int) -> Void)?
    public var onFocus: (() -> Void)?
    public var onBlur: (() -> Void)?

    public var placeholder: String? {
        get { hint.text }
        set {
            hint.text = newValue
            hint.sizeToFit()
        }
    }

    private(set) var snapshotError: Error?
    private(set) var rendered: PenSnapshot?
    private let history = PenHistory()
    private let hint = UILabel()
    private var styles = PenStyles(nil)
    private let decorations = PenDecorations()
    private var decorationWidth: CGFloat?
    private var sequence = 0
    // the newest frame, held while marked text is on screen
    private var deferred: PenSnapshot?
    private var applying = false
    // the text and selection Pen has been told about, including input it has not acknowledged yet
    private var sentText = ""
    private var sentSelection = NSRange(location: 0, length: 0)
    private var proposed: PenEdit?

    public override var undoManager: UndoManager? { history }

    public override init(frame: CGRect, textContainer: NSTextContainer?) {
        super.init(frame: frame, textContainer: textContainer)
        history.view = self
        delegate = self
        backgroundColor = .clear
        font = .preferredFont(forTextStyle: .body)
        textColor = .label
        adjustsFontForContentSizeCategory = true
        textContainerInset = UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        self.textContainer.lineFragmentPadding = 0
        hint.font = font
        hint.textColor = .placeholderText
        hint.isAccessibilityElement = false
        hint.frame.origin = CGPoint(x: textContainerInset.left, y: textContainerInset.top)
        addSubview(hint)
        layer.addSublayer(decorations)
    }

    public required init?(coder: NSCoder) { nil }

    // an undecodable frame blocks editing and fails flush until a valid frame is displayed
    func apply(json: String) {
        do {
            apply(try JSONDecoder().decode(PenSnapshot.self, from: Data(json.utf8)))
        } catch {
            snapshotError = error
            isEditable = false
        }
    }

    public func apply(_ snapshot: PenSnapshot) {
        // a remounted view rejoins the surface's sequence, later frames must cover all local input
        if rendered == nil && sequence == 0 { sequence = snapshot.ack }
        let lastRevision = deferred?.revision ?? rendered?.revision ?? 0
        guard snapshot.ack == sequence, snapshot.revision >= lastRevision else { return }
        guard markedTextRange == nil else {
            deferred = snapshot
            return
        }

        applying = true
        defer { applying = false }
        if snapshotError != nil {
            snapshotError = nil
            isEditable = true
        }
        let change = PenEdit.difference(from: sentText, to: snapshot.text)
        let styleChanged = rendered?.textStyle != snapshot.textStyle
        if styleChanged {
            styles = PenStyles(snapshot.textStyle)
            hint.font = styles.font
            hint.textColor = UIColor(penHex: snapshot.textStyle?.placeholderColor) ?? .placeholderText
            hint.sizeToFit()
        }
        if change != nil || sentText != rendered?.text || rendered?.runs != snapshot.runs || styleChanged {
            textStorage.beginEditing()
            if let change { textStorage.replaceCharacters(in: change.range, with: change.text) }
            textStorage.applyStyles(snapshot.runs, styles: styles)
            textStorage.endEditing()
        }
        sentText = snapshot.text
        proposed = nil
        rendered = snapshot
        deferred = nil
        let start = min(max(0, snapshot.start), textStorage.length)
        let end = min(max(start, snapshot.end), textStorage.length)
        sentSelection = NSRange(location: start, length: end - start)
        if selectedRange != sentSelection {
            selectedRange = sentSelection
            if isFirstResponder { scrollRangeToVisible(sentSelection) }
        }
        // an empty block has no characters to carry its style, so typing takes it from the run
        if let run = snapshot.runs.first(where: { $0.start == selectedRange.location && $0.start == $0.end }) {
            let attributes = run.attributes(styles)
            var typing = typingAttributes
            for key in penStyleKeys { typing[key] = attributes[key] }
            if !(typing as NSDictionary).isEqual(to: typingAttributes) { typingAttributes = typing }
        }
        hint.isHidden = hasText
        decorationWidth = nil
        setNeedsLayout()
        history.complete()
        onRendered?(snapshot.revision)
    }

    /// Commit marked text and send any pending edit. Returns the last input sequence.
    @discardableResult
    public func flush() -> Int {
        if markedTextRange != nil { unmarkText() } else { sendEdit() }
        return sequence
    }

    func send(_ input: [String: Any]) {
        sequence += 1
        onInput?(input.merging(["seq": sequence, "revision": rendered?.revision ?? 0]) { $1 })
    }

    private func sendEdit() {
        hint.isHidden = hasText
        guard !applying, markedTextRange == nil else { return }
        let updated = textStorage.string
        let change = PenEdit.difference(from: sentText, to: updated, proposed: proposed)
        proposed = nil
        guard let change else {
            if let deferred { apply(deferred) }
            return
        }
        sentText = updated
        sentSelection = selectedRange
        deferred = nil
        send(["start": change.range.location, "end": NSMaxRange(change.range), "text": change.text,
              "selectionStart": selectedRange.location, "selectionEnd": NSMaxRange(selectedRange)])
    }

    private func sendSelection() {
        sentSelection = selectedRange
        send(["start": selectedRange.location, "end": NSMaxRange(selectedRange)])
    }

    public override func unmarkText() {
        super.unmarkText()
        sendEdit()
    }

    public func textViewDidBeginEditing(_ textView: UITextView) {
        onFocus?()
        sendSelection()
    }

    public func textViewDidEndEditing(_ textView: UITextView) {
        flush()
        onBlur?()
    }

    public func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
        proposed = PenEdit(range: range, text: text)
        return true
    }

    public func textViewDidChange(_ textView: UITextView) {
        sendEdit()
    }

    public func textViewDidChangeSelection(_ textView: UITextView) {
        guard isFirstResponder, !applying, markedTextRange == nil, selectedRange != sentSelection,
              textStorage.string.utf16.elementsEqual(sentText.utf16) else { return }
        sendSelection()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        guard let rendered, bounds.width > 0, decorationWidth != bounds.width,
              markedTextRange == nil, rendered.ack == sequence else { return }
        decorationWidth = bounds.width
        decorations.draw(rendered, styles: styles, in: self)
    }
}
#endif
