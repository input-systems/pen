#if canImport(UIKit)
import UIKit

private let textPadding: CGFloat = 16

/// A UITextView that displays Pen snapshots and sends its input back to Pen.
public final class PenTextView: UITextView, UITextViewDelegate {
    /// Edits, selections and history requests as the surface's `NativeInput`, sharing one sequence.
    public var onInput: (([String: Any]) -> Void)?
    /// Reports the revision applied to the text view. Forward it to the surface's `rendered` method.
    public var onRendered: ((Int) -> Void)?
    public var onFocus: (() -> Void)?
    public var onBlur: (() -> Void)?

    var onContentHeightChange: ((CGFloat) -> Void)?
    private enum CaretReveal { case requested, afterResize }
    private var caretReveal: CaretReveal?
    private var measuredHeight: CGFloat?
    private weak var viewport: UIScrollView?
    private var viewportObservation: NSKeyValueObservation?

    public override var isScrollEnabled: Bool {
        didSet {
            guard oldValue != isScrollEnabled else { return }
            measuredHeight = nil
            updateViewport()
            setNeedsLayout()
        }
    }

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
    var clipboard = PenClipboard.general
    private var pendingCopy: (cut: Bool, range: NSRange, scope: String?, change: Int)?
    public var acceptsImages = false
    public var isImportingImages: Bool { photos.loading }
    public var onImageImportChange: ((Bool) -> Void)?
    public var onImagePreviewError: ((String, String) -> Void)?
    public func cancelImageImport() { photos.cancel() }
    lazy var photos = PenPhotos(view: self)
    private var needsImageRedraw = false
    private lazy var pictures = PenImages(view: self)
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
        pictures.installGestures()
        backgroundColor = .clear
        font = .preferredFont(forTextStyle: .body)
        textColor = .label
        textContainerInset = UIEdgeInsets(top: textPadding, left: textPadding, bottom: textPadding, right: textPadding)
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
            pendingCopy = nil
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
        photos.releaseFiles()
        guard markedTextRange == nil else {
            deferred = snapshot
            return
        }

        applying = true
        if snapshotError != nil {
            snapshotError = nil
            isEditable = true
        }
        let change = PenEdit.difference(from: sentText, to: snapshot.text)
        if let change { photos.track(change) }
        photos.trackImages(snapshot.images)
        if rendered?.textStyle != snapshot.textStyle { styles = nil }
        if needsImageRedraw || change != nil || sentText != rendered?.text || rendered?.runs != snapshot.runs || rendered?.images != snapshot.images || styles == nil {
            needsImageRedraw = false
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
            if isFirstResponder && isScrollEnabled { scrollRangeToVisible(sentSelection) }
        }
        applyTypingAttributes(snapshot)
        hint.isHidden = hasText
        if decorationWidth == nil { setNeedsLayout() }
        if history.complete(), viewport != nil, isFirstResponder {
            // History can replace the text and move the selection in one frame.
            layoutIfNeeded()
            caretReveal = .requested
            updateCaretVisibility()
        }
        applying = false
        onRendered?(snapshot.revision)
        if let pending = pendingCopy {
            pendingCopy = nil
            guard pending.range == selectedRange, pending.scope == snapshot.clipboardScope,
                  pending.change == clipboard.changeCount, change == nil else { return }
            copySelection(cut: pending.cut)
        }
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
        pictures.apply(snapshot)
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
        pendingCopy = nil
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
        photos.track(change)
        sentText = updated
        sentSelection = selectedRange
        deferred = nil
        send(["start": change.range.location, "end": NSMaxRange(change.range), "text": change.text,
              "selectionStart": selectedRange.location, "selectionEnd": NSMaxRange(selectedRange)])
    }

    private func sendSelection() {
        requestCaretReveal()
        sentSelection = selectedRange
        send(["start": selectedRange.location, "end": NSMaxRange(selectedRange)])
    }

    public func pickImages() {
        guard acceptsImages, isEditable, !isImportingImages else { return }
        flush()
        photos.pick()
    }

    public override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(paste(_:)), isEditable, clipboard.hasRichText || (acceptsImages && UIPasteboard.general.hasImages) { return true }
        return super.canPerformAction(action, withSender: sender)
    }

    public override func copy(_ sender: Any?) { copySelection(cut: false) }
    public override func cut(_ sender: Any?) { copySelection(cut: true) }

    private func copySelection(cut: Bool) {
        guard !cut || isEditable, selectedRange.length > 0 else { return }
        guard markedTextRange == nil else { return cut ? super.cut(nil) : super.copy(nil) }
        // The user can copy before the frame for a new selection reaches UIKit.
        if sentSelection != selectedRange { sendSelection() }
        guard let rendered else { return }
        if rendered.ack != sequence {
            pendingCopy = (cut, selectedRange, rendered.clipboardScope, clipboard.changeCount)
            return
        }
        guard let selection = rendered.clipboard else {
            return cut ? super.cut(nil) : super.copy(nil)
        }
        clipboard.write(selection, scope: rendered.clipboardScope)
        if cut { deleteBackward() }
    }

    public override func paste(_ sender: Any?) {
        guard isEditable else { return }
        if acceptsImages && UIPasteboard.general.hasImages {
            flush()
            photos.load(UIPasteboard.general.itemProviders)
        } else if let paste = clipboard.richText(scope: rendered?.clipboardScope) {
            flush()
            send(["start": selectedRange.location, "end": NSMaxRange(selectedRange), "paste": paste])
            requestCaretReveal()
        } else {
            super.paste(sender)
        }
    }

    func redrawImages() {
        guard let rendered, rendered.ack == sequence, markedTextRange == nil else {
            needsImageRedraw = true
            return
        }
        applying = true
        defer { applying = false }
        let range = selectedRange
        textStorage.beginEditing()
        pictures.apply(rendered)
        textStorage.endEditing()
        selectedRange = range
        decorationWidth = nil
        setNeedsLayout()
    }

    public override func unmarkText() {
        super.unmarkText()
        sendEdit()
        photos.finishIfReady()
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
        if text.contains("\u{fffc}") { return false }
        proposed = PenEdit(range: range, text: text)
        return true
    }

    public func textViewDidChange(_ textView: UITextView) {
        requestCaretReveal()
        sendEdit()
    }

    public func textViewDidChangeSelection(_ textView: UITextView) {
        guard isFirstResponder, !applying, markedTextRange == nil, selectedRange != sentSelection,
              textStorage.string.utf16.elementsEqual(sentText.utf16) else { return }
        sendSelection()
    }

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil {
            pendingCopy = nil
            photos.cancel()
        }
        updateViewport()
    }

    private func updateViewport() {
        viewportObservation = nil
        viewport = nil
        caretReveal = nil
        guard !isScrollEnabled, window != nil else { return }
        var parent = superview
        while let view = parent, !(view is UIScrollView) { parent = view.superview }
        viewport = parent as? UIScrollView
        viewportObservation = viewport?.observe(\.bounds, options: [.old, .new]) { [weak self] _, change in
            guard change.oldValue?.size != change.newValue?.size else { return }
            MainActor.assumeIsolated { self?.requestCaretReveal() }
        }
        requestCaretReveal()
    }

    // A snapshot can reflow the text while the reader is looking elsewhere.
    private func requestCaretReveal() {
        guard viewport != nil, isFirstResponder else { return }
        caretReveal = .requested
        setNeedsLayout()
    }

    private func layoutEmbeddedEditor(previousOffset: CGPoint?) {
        guard !isScrollEnabled, bounds.width > 0 else { return }
        let constraint = CGSize(width: bounds.width, height: .greatestFiniteMagnitude)
        let height = ceil(sizeThatFits(constraint).height)
        if measuredHeight != height {
            measuredHeight = height
            // A second pass belongs to the measurement that requested it.
            if caretReveal == .afterResize { caretReveal = nil }
            onContentHeightChange?(height)
        }

        updateCaretVisibility(previousOffset: previousOffset)
    }

    private func updateCaretVisibility(previousOffset: CGPoint? = nil) {
        guard let viewport, let height = measuredHeight else { return }
        if !isFirstResponder || viewport.isDragging || viewport.isDecelerating {
            caretReveal = nil
        }
        guard let request = caretReveal, request == .requested || bounds.height >= height,
              let selection = selectedTextRange else {
            // UIKit can scroll the parent for a selection moved by a snapshot.
            if let previousOffset, viewport.contentOffset != previousOffset { viewport.contentOffset = previousOffset }
            return
        }
        caretReveal = bounds.height < height ? .afterResize : nil
        let caret = convert(caretRect(for: selection.end), to: viewport)
        let inset = viewport.adjustedContentInset
        let visible = viewport.bounds.inset(by: inset)
        guard !visible.isEmpty, !caret.isEmpty else { return }

        let availableHeight = max(0, visible.height - caret.height)
        let caretPadding = min(textContainerInset.bottom, availableHeight / 2)
        let target = caret.insetBy(dx: 0, dy: -caretPadding)
        let delta: CGFloat
        if target.maxY > visible.maxY {
            delta = target.maxY - visible.maxY
        } else if target.minY < visible.minY {
            delta = target.minY - visible.minY
        } else {
            return
        }

        // The host may not have applied the measured height yet.
        let maxOffsetY = viewport.contentSize.height + inset.bottom - viewport.bounds.height
        let targetOffsetY = viewport.contentOffset.y + delta
        viewport.contentOffset.y = max(-inset.top, min(targetOffsetY, maxOffsetY))
    }

    public override func layoutSubviews() {
        let offset = viewport?.contentOffset
        super.layoutSubviews()
        defer { layoutEmbeddedEditor(previousOffset: offset) }
        guard let rendered, bounds.width > 0, decorationWidth != bounds.width,
              markedTextRange == nil, rendered.ack == sequence else { return }
        if styles == nil || pictures.widthChanged {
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
