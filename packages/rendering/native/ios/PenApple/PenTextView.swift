#if canImport(UIKit)
import UIKit

/// A UITextView that displays Pen snapshots and sends its input back to Pen.
public final class PenTextView: UITextView, UITextViewDelegate {
    /// Edits, selections and history requests as the surface's `NativeInput`, sharing one sequence.
    public var onInput: (([String: Any]) -> Void)?
    /// Reports the revision applied to the text view. Forward it to the surface's `rendered` method.
    public var onRendered: ((Int) -> Void)?
    public var onFocus: (() -> Void)?
    public var onBlur: (() -> Void)?

    public var placeholder: String? {
        get { hint.text }
        set {
            hint.text = newValue
            decorationWidth = nil
            setNeedsLayout()
        }
    }

    private(set) var snapshotError: Error?
    private(set) var rendered: PenSnapshot?
    private let history = PenHistory()
    private let hint = UILabel()
    private var styles: PenStyles?
    private let decorations = PenDecorations()
    private var decorationWidth: CGFloat?
    private var sequence = 0
    // a discarded composition frame can still be newer than the one on screen
    private var latestRevision = 0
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
        textContainerInset = UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        self.textContainer.lineFragmentPadding = 0
        hint.font = font
        hint.textColor = .placeholderText
        hint.isAccessibilityElement = false
        addSubview(hint)
        layer.addSublayer(decorations)
        if #available(iOS 17.0, *) {
            let traits: [UITrait] = [UITraitPreferredContentSizeCategory.self, UITraitDisplayScale.self]
            registerForTraitChanges(traits + UITraitCollection.systemTraitsAffectingColorAppearance) {
                (view: PenTextView, previous: UITraitCollection) in
                view.invalidateAppearance(previous)
            }
        }
    }

    @available(iOS, introduced: 16.4, deprecated: 17.0)
    public override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        if #unavailable(iOS 17.0) { invalidateAppearance(previousTraitCollection) }
    }

    private func invalidateAppearance(_ previous: UITraitCollection?) {
        if previous?.preferredContentSizeCategory != traitCollection.preferredContentSizeCategory {
            styles = nil
        }
        decorationWidth = nil
        setNeedsLayout()
    }

    public required init?(coder: NSCoder) { nil }

    // an undecodable frame blocks editing and fails flush until a valid frame is displayed
    func apply(json: String) {
        do {
            apply(try JSONDecoder().decode(PenSnapshot.self, from: Data(json.utf8)))
        } catch {
            deferred = nil
            snapshotError = error
            isEditable = false
        }
    }

    /// Displays a snapshot once it covers all local input and marked text has finished.
    /// Older revisions and snapshots that omit pending input are ignored.
    public func apply(_ snapshot: PenSnapshot) {
        // a remounted view rejoins the surface's sequence, later frames must cover all local input
        if rendered == nil && sequence == 0 { sequence = snapshot.ack }
        guard snapshot.ack == sequence, snapshot.revision >= latestRevision else { return }
        latestRevision = snapshot.revision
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
        if rendered?.textStyle != snapshot.textStyle { styles = nil }
        if change != nil || sentText != rendered?.text || rendered?.runs != snapshot.runs || styles == nil {
            applyText(snapshot, change: change)
            decorationWidth = nil
        }
        if rendered?.cursors != snapshot.cursors { decorationWidth = nil }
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
        applyTypingAttributes(snapshot)
        hint.isHidden = hasText
        if decorationWidth == nil { setNeedsLayout() }
        history.complete()
        onRendered?(snapshot.revision)
    }

    private func applyText(_ snapshot: PenSnapshot, change: PenEdit? = nil) {
        let resolved = styles ?? PenStyles(snapshot.textStyle, traits: traitCollection)
        if styles == nil {
            styles = resolved
            hint.font = resolved.font
            hint.textColor = UIColor(penHex: snapshot.textStyle?.placeholderColor) ?? .placeholderText
        }
        textStorage.beginEditing()
        if let change { textStorage.replaceCharacters(in: change.range, with: change.text) }
        textStorage.applyStyles(snapshot.runs, styles: resolved)
        textStorage.endEditing()
    }

    private func layoutPlaceholder() -> CGFloat? {
        guard !hint.isHidden, let text = hint.text, !text.isEmpty else { return nil }
        let caret = caretRect(for: beginningOfDocument)
        let paragraph = typingAttributes[.paragraphStyle] as? NSParagraphStyle
        hint.font = typingAttributes[.font] as? UIFont ?? styles?.font

        // UIKit positions the insertion point. Constrain long hints to the same line.
        let left = textContainerInset.left + (paragraph?.firstLineHeadIndent ?? 0)
        let right = bounds.width - textContainerInset.right
        let availableWidth = max(0, right - left)
        let width = min(hint.intrinsicContentSize.width, availableWidth)
        let origin = paragraph?.alignment == .center ? caret.midX - width / 2 : caret.midX
        let x = max(left, min(origin, right - width))
        hint.frame = CGRect(x: x, y: caret.minY, width: width, height: caret.height)
        return hint.frame.minX
    }

    // an empty block has no characters to carry its style, so typing takes it from the run
    private func applyTypingAttributes(_ snapshot: PenSnapshot) {
        if let styles, let run = snapshot.runs.first(where: { $0.start == selectedRange.location && $0.start == $0.end }) {
            let attributes = run.attributes(styles)
            var typing = typingAttributes
            for key in penStyleKeys { typing[key] = attributes[key] }
            if !(typing as NSDictionary).isEqual(to: typingAttributes) { typingAttributes = typing }
        }
    }

    /// Commits marked text and sends any pending edit.
    /// Pass the returned sequence to the surface's `flush` method before reading the document.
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
        if styles == nil {
            applyText(rendered)
            applyTypingAttributes(rendered)
        }
        guard let styles else { return }
        decorationWidth = bounds.width
        let placeholderX = layoutPlaceholder()
        decorations.draw(rendered, styles: styles, in: self, placeholderX: placeholderX)
    }
}
#endif
