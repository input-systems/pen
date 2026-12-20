import Foundation
#if canImport(UIKit)
import PhotosUI
import UIKit
#endif
import Testing
@testable import PenApple

@Test func editsUseUTF16WithoutSplittingSurrogatePairs() {
    let samples = ["", "aaaa", "a\n", "👍🏽", "👍🏻", "🙂", "🚀", "🧪", "\u{1F400}", "\u{1F800}", "😀\n😀",
                   "😀a😀", "こんにちは", "é", "e\u{301}", "🇳🇱", "ab😀c", "\u{fffc}"]
    for original in samples {
        for updated in samples {
            let edit = PenEdit.difference(from: original, to: updated)
            if let edit {
                let result = (original as NSString).replacingCharacters(in: edit.range, with: edit.text)
                #expect(result.utf16.elementsEqual(updated.utf16))
            } else {
                #expect(original.utf16.elementsEqual(updated.utf16))
            }
        }
    }
}

@Test func repeatedTextPreservesTheEditedRange() throws {
    let inserted = PenEdit(range: NSRange(location: 1, length: 0), text: "a")
    let edit = try #require(PenEdit.difference(from: "aaaa", to: "aaaaa", proposed: inserted))
    #expect(edit.range == inserted.range)
}

@Test func autocorrectionCanReplaceTheProposedEdit() throws {
    let space = PenEdit(range: NSRange(location: 3, length: 0), text: " ")
    let edit = try #require(PenEdit.difference(from: "teh", to: "the ", proposed: space))
    #expect(edit.range == NSRange(location: 1, length: 2))
    #expect(edit.text == "he ")
}

private let frame = """
    {
      "text":"Hi 🌍","runs":[{"start":0,"end":5,"block":"paragraph","bold":true,"italic":false,
      "underline":false,"strikethrough":false}],
      "start":3,"end":5,"ack":0,"revision":7,"canUndo":true,"canRedo":false,
      "cursors":[{"start":0,"end":2,"color":"#3166CF"}]
    }
    """

private func snapshot() throws -> PenSnapshot {
    try JSONDecoder().decode(PenSnapshot.self, from: Data(frame.utf8))
}

@Test func snapshotsDecodeTheSurfaceFrame() throws {
    let state = try snapshot()
    #expect(state.runs.first?.end == state.text.utf16.count)
    #expect(state.runs.first?.bold == true)
    #expect(state.runs.first?.link == nil)
    #expect(state.cursors.first?.end == 2)
}

#if canImport(UIKit)
private func state(_ text: String = "", revision: Int = 1, ack: Int = 0, selection: NSRange = NSRange()) -> PenSnapshot {
    PenSnapshot(
        text: text, runs: [], start: selection.location, end: NSMaxRange(selection), ack: ack,
        revision: revision, canUndo: true, canRedo: true, cursors: []
    )
}

private typealias Input = [String: Any]

private extension Input {
    var name: String { self["text"] as? String ?? self["history"] as? String ?? "selection" }
}

private enum EmbeddedLayout {
    static let viewportSize = CGSize(width: 320, height: 480)
    static let editorSize = CGSize(width: viewportSize.width, height: 96)
    static let headerHeight: CGFloat = 200
    static let keyboardHeight: CGFloat = 100
    static let accessoryHeight: CGFloat = 50
}

@MainActor @Test("API6: only an embedded editor reports its natural height, including reflow and shrinkage")
func embeddedEditorHeight() throws {
    let view = PenTextView(frame: CGRect(origin: .zero, size: EmbeddedLayout.editorSize), textContainer: nil)
    var height: CGFloat?
    view.onContentHeightChange = { height = $0 }
    view.apply(state("Short"))
    view.layoutIfNeeded()
    #expect(height == nil)

    view.isScrollEnabled = false
    view.layoutIfNeeded()
    let short = try #require(height)
    view.apply(state(String(repeating: "A longer line ", count: 25), revision: 2))
    view.layoutIfNeeded()
    let long = try #require(height)
    #expect(long > short)
    view.frame.size.width /= 2
    view.layoutIfNeeded()
    #expect(try #require(height) > long)
    view.apply(state("Short", revision: 3))
    view.layoutIfNeeded()
    #expect(height == short)
    height = nil
    view.isScrollEnabled = true
    view.layoutIfNeeded()
    #expect(height == nil)
    view.isScrollEnabled = false
    view.layoutIfNeeded()
    #expect(height == short)
}

private final class Viewport: UIScrollView {
    var simulatesDrag = false
    override var isDragging: Bool { simulatesDrag }
    var measuredHeight: CGFloat?
}

@MainActor private func focusedEditor(_ text: String) throws -> (UIWindow, Viewport, PenTextView) {
    let window = UIWindow(frame: CGRect(origin: .zero, size: EmbeddedLayout.viewportSize))
    let viewport = Viewport(frame: window.bounds)
    viewport.contentInsetAdjustmentBehavior = .never
    let origin = CGPoint(x: 0, y: EmbeddedLayout.headerHeight)
    let view = PenTextView(frame: CGRect(origin: origin, size: EmbeddedLayout.editorSize), textContainer: nil)
    window.addSubview(viewport)
    viewport.addSubview(view)
    view.onContentHeightChange = { [weak viewport] in viewport?.measuredHeight = $0 }
    // The test controls viewport changes directly, without the system keyboard resizing the window.
    view.inputView = UIView()
    view.isScrollEnabled = false
    view.apply(state(text, selection: NSRange(location: text.utf16.count, length: 0)))
    window.makeKeyAndVisible()
    view.layoutIfNeeded()
    view.frame.size.height = try #require(viewport.measuredHeight)
    viewport.contentSize = CGSize(width: viewport.bounds.width, height: view.frame.maxY)
    try #require(view.becomeFirstResponder())
    view.layoutIfNeeded()
    return (window, viewport, view)
}

@MainActor @Test("API6: local input and viewport changes reveal the caret, remote reflow leaves the reader in place")
func embeddedEditorScrolling() throws {
    let line = "line\n"
    let text = String(repeating: line, count: 19)
    let (window, viewport, view) = try focusedEditor(text)
    defer { window.isHidden = true }
    #expect(viewport.contentOffset.y > 0)
    viewport.contentOffset = .zero
    let updated = "new\n" + text
    view.apply(state(updated, revision: 2, ack: view.flush(), selection: NSRange(location: updated.utf16.count, length: 0)))
    view.layoutIfNeeded()
    #expect(viewport.contentOffset == .zero)
    view.insertText("\n")
    view.layoutIfNeeded()
    view.frame.size.height = try #require(viewport.measuredHeight)
    viewport.contentSize.height = view.frame.maxY
    view.layoutIfNeeded()
    let end = try #require(view.selectedTextRange).end
    #expect(viewport.bounds.contains(view.convert(view.caretRect(for: end), to: viewport)))
    let previous = viewport.contentOffset.y
    viewport.bounds.size.height -= EmbeddedLayout.keyboardHeight
    view.layoutIfNeeded()
    #expect(viewport.contentOffset.y > previous)

    // The host can cap the height instead of accepting further growth.
    view.insertText("\n")
    view.layoutIfNeeded()
    viewport.contentOffset = .zero
    view.apply(state("remote\n" + updated, revision: 3, ack: view.flush(), selection: view.selectedRange))
    view.layoutIfNeeded()
    #expect(viewport.contentOffset == .zero)

    // A drag can start between a resize and the layout that would reveal the caret.
    viewport.bounds.size.height -= EmbeddedLayout.accessoryHeight
    viewport.simulatesDrag = true
    let remote = "another line\n" + updated
    view.apply(state(remote, revision: 4, ack: view.flush(), selection: NSRange(location: remote.utf16.count, length: 0)))
    view.layoutIfNeeded()
    #expect(viewport.contentOffset == .zero)
    viewport.simulatesDrag = false
    view.setNeedsLayout()
    view.layoutIfNeeded()
    #expect(viewport.contentOffset == .zero)

    view.selectedRange = NSRange(location: updated.utf16.count - line.utf16.count, length: 0)
    view.layoutIfNeeded()
    #expect(viewport.contentOffset.y > 0)
}

@MainActor @Test("API6: a delayed resize cannot reveal the caret after another reflow")
func embeddedEditorDelayedResize() throws {
    let text = String(repeating: "line\n", count: 35)
    let (window, viewport, view) = try focusedEditor(text)
    defer { window.isHidden = true }
    view.insertText("\n")
    view.layoutIfNeeded()
    let delayedHeight = try #require(viewport.measuredHeight)
    try #require(delayedHeight > view.bounds.height)

    viewport.contentOffset = .zero
    let remote = "remote\n" + text + "\n"
    view.apply(state(remote, revision: 2, ack: view.flush(), selection: NSRange(location: remote.utf16.count, length: 0)))
    view.frame.size.height = delayedHeight
    viewport.contentSize.height = view.frame.maxY
    view.layoutIfNeeded()
    let newHeight = try #require(viewport.measuredHeight)
    try #require(newHeight > delayedHeight)
    #expect(viewport.contentOffset == .zero)

    view.frame.size.height = newHeight
    viewport.contentSize.height = view.frame.maxY
    view.layoutIfNeeded()
    #expect(viewport.contentOffset == .zero)
}

@MainActor @Test("API6: native undo and redo reveal the restored selection only after acknowledgment")
func embeddedEditorHistory() throws {
    let text = String(repeating: "line\n", count: 90)
    let (window, viewport, view) = try focusedEditor(text)
    defer { window.isHidden = true }
    let history = try #require(view.undoManager)
    viewport.contentInset.bottom = EmbeddedLayout.keyboardHeight
    view.insertText("a")
    view.apply(state(text + "a", revision: 2, ack: view.flush(), selection: view.selectedRange))

    func check(_ action: () -> Void, restores restored: String, revision: Int) throws {
        view.selectedRange = NSRange()
        view.layoutIfNeeded()
        viewport.contentOffset = .zero
        var sequence: Int?
        view.onInput = { input in
            if input["history"] != nil { sequence = input["seq"] as? Int }
        }
        action()
        let ack = try #require(sequence)
        view.layoutIfNeeded()
        #expect(viewport.contentOffset == .zero)

        let selection = NSRange(location: restored.utf16.count, length: 0)
        view.apply(state(restored, revision: revision, ack: ack, selection: selection))
        try #require(view.isFirstResponder)
        #expect(viewport.contentOffset.y > 0)
        view.frame.size.height = try #require(viewport.measuredHeight)
        viewport.contentSize.height = view.frame.maxY
        view.layoutIfNeeded()
        #expect(view.selectedRange == selection)
        let end = try #require(view.selectedTextRange).end
        let caret = view.convert(view.caretRect(for: end), to: viewport)
        #expect(viewport.contentSize.height >= caret.maxY)
        #expect(viewport.bounds.inset(by: viewport.adjustedContentInset).contains(caret))
    }

    try check(history.undo, restores: text, revision: 3)
    try check(history.redo, restores: text + "a", revision: 4)
}

@MainActor @Test func inputsMatchTheSurfaceEvents() throws {
    let view = PenTextView()
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    view.apply(state("Hi", revision: 9, selection: NSRange(location: 2, length: 0)))
    view.textViewDidBeginEditing(view)
    view.insertText("🌍")
    view.flush()
    try #require(view.undoManager).undo()
    #expect(inputs.map { $0 as NSDictionary } == [
        ["seq": 1, "revision": 9, "start": 2, "end": 2],
        ["seq": 2, "revision": 9, "start": 2, "end": 2, "text": "🌍", "selectionStart": 4, "selectionEnd": 4],
        ["seq": 3, "revision": 9, "history": "undo"]
    ])
}

@MainActor @Test func anUndecodableFrameBlocksEditingUntilAValidFrameIsRendered() {
    let view = PenTextView()
    view.apply(state("old", revision: 3))
    let style = #""bold":false,"italic":false,"underline":false,"strikethrough":false"#
    let snapshot = """
        {
          "text":"One\\nTwo","runs":[{"start":0,"end":3,"block":"paragraph",\(style)},
          {"start":4,"end":7,"block":"bulletListItem","indent":0.5,\(style)}],
          "start":0,"end":0,"ack":0,"revision":4,"canUndo":false,"canRedo":false,"cursors":[]
        }
        """
    view.apply(json: snapshot)
    #expect(view.text == "old")
    #expect(view.snapshotError != nil)
    #expect(!view.isEditable)
    view.apply(state("obsolete", revision: 2))
    #expect(view.snapshotError != nil)
    view.apply(json: snapshot.replacingOccurrences(of: "0.5", with: "0"))
    #expect(view.snapshotError == nil)
    #expect(view.isEditable)
    #expect(view.text == "One\nTwo")
}

@MainActor @Test("API6: an empty block's placeholder follows its insertion point")
func placeholderFollowsEmptyBlock() throws {
    let editorSize = CGSize(width: 320, height: 200)
    let narrowWidth: CGFloat = 180
    let listIndent: CGFloat = 20
    let horizontalTolerance: CGFloat = 0.5
    let verticalTolerance: CGFloat = 1

    let view = PenTextView(frame: CGRect(origin: .zero, size: editorSize), textContainer: nil)
    view.placeholder = "Write"
    let hint = try #require(view.subviews.compactMap { $0 as? UILabel }.first { $0.text == "Write" })

    func apply(_ block: String, alignment: String = "natural", indent: Int = 0) {
        view.apply(json: """
            {
              "text":"","runs":[{"start":0,"end":0,"block":"\(block)","textAlignment":"\(alignment)",
                "indent":\(indent),"bold":false,"italic":false,"underline":false,"strikethrough":false}],
              "start":0,"end":0,"ack":0,"revision":1,"canUndo":false,"canRedo":false,"cursors":[],
              "textStyle":{"listIndent":\(listIndent)}
            }
            """)
        view.layoutIfNeeded()
    }

    for block in ["bulletListItem", "numberedListItem", "blockquote", "heading", "codeBlock",
                  "checkListItem", "toggle", "callout", "paragraph"] {
        apply(block, indent: 1)
        let caret = view.caretRect(for: view.beginningOfDocument)
        #expect(!hint.isHidden)
        #expect(abs(hint.frame.minX - caret.midX) < horizontalTolerance, "\(block)")
        #expect(abs(hint.frame.midY - caret.midY) <= verticalTolerance, "\(block)")
        #expect(hint.font == view.typingAttributes[.font] as? UIFont, "\(block)")
    }

    apply("bulletListItem", alignment: "center")
    #expect(abs(hint.frame.midX - view.caretRect(for: view.beginningOfDocument).midX) < horizontalTolerance)
    let bullet = try marker(in: view)
    #expect(bullet.frame.maxX < hint.frame.minX)

    apply("numberedListItem", alignment: "right")
    view.placeholder = "A much longer placeholder that needs to truncate"
    view.frame.size.width = narrowWidth
    view.layoutIfNeeded()
    #expect(abs(hint.frame.maxX - view.caretRect(for: view.beginningOfDocument).midX) < horizontalTolerance)
    #expect(hint.frame.minX >= view.textContainerInset.left + listIndent)
    let number = try marker(in: view)
    #expect(number.frame.maxX < hint.frame.minX)

    view.semanticContentAttribute = .forceRightToLeft
    view.placeholder = "اكتب رسالة"
    apply("paragraph")
    #expect(hint.frame.minX >= view.textContainerInset.left)
    #expect(hint.frame.maxX <= view.bounds.width - view.textContainerInset.right)

    view.semanticContentAttribute = .unspecified
    apply("paragraph", alignment: "justify")
    #expect(abs(hint.frame.minX - view.caretRect(for: view.beginningOfDocument).midX) < horizontalTolerance)
    #expect(view.text.isEmpty)
    #expect(view.flush() == 0)
}

@MainActor @Test func emptyBlocksStyleTheirNewlinesAndTheFinalCaret() throws {
    let view = PenTextView()
    let flags = #""bold":false,"italic":false,"underline":false,"strikethrough":false"#
    let json = """
        {
          "text":"A\\n\\n\\n","runs":[
            {"start":0,"end":1,"block":"paragraph",\(flags)},
            {"start":2,"end":2,"block":"bulletListItem","indent":1,\(flags)},
            {"start":3,"end":3,"block":"paragraph","textAlignment":"right",\(flags)},
            {"start":4,"end":4,"block":"paragraph","textAlignment":"center",\(flags)}],
          "start":4,"end":4,"ack":0,"revision":1,"canUndo":false,"canRedo":false,"cursors":[],
          "textStyle":{"listIndent":20,"paragraphSpacing":8}
        }
        """
    view.apply(json: json)
    try #require(view.text == "A\n\n\n")
    let list = view.textStorage.attribute(.paragraphStyle, at: 2, effectiveRange: nil) as? NSParagraphStyle
    let paragraph = view.textStorage.attribute(.paragraphStyle, at: 3, effectiveRange: nil) as? NSParagraphStyle
    #expect(list?.firstLineHeadIndent == 40)
    #expect(list?.headIndent == 40)
    #expect(paragraph?.paragraphSpacing == 8)
    #expect(paragraph?.alignment == .right)
    #expect((view.typingAttributes[.paragraphStyle] as? NSParagraphStyle)?.alignment == .center)
}

@MainActor @Test func documentStylesOverrideHostDefaultsAndClearOnTheNextFrame() throws {
    let view = PenTextView()
    let styled = frame.replacingOccurrences(of: #""block":"paragraph""#, with:
        ##""block":"paragraph","textAlignment":"center","textColor":"#cc3434ff","backgroundColor":"#ffee66""##)
    view.apply(json: styled)
    let storage = view.textStorage
    let attrs = storage.attributes(at: 0, effectiveRange: nil)
    #expect(attrs[.foregroundColor] as? UIColor == UIColor(penHex: "#cc3434"))
    #expect(attrs[.backgroundColor] as? UIColor == UIColor(penHex: "#fe6"))
    #expect((attrs[.paragraphStyle] as? NSParagraphStyle)?.alignment == .center)
    let themed = frame.replacingOccurrences(of: #""ack":0"#, with:
        ##""ack":0,"textStyle":{"fontSize":25,"color":"#125","paragraphSpacing":8,"lineSpacing":3}"##)
    view.apply(json: themed)
    let updated = storage.attributes(at: 0, effectiveRange: nil)
    #expect(updated[.backgroundColor] == nil)
    #expect(updated[.foregroundColor] as? UIColor == UIColor(penHex: "#112255"))
    #expect((updated[.paragraphStyle] as? NSParagraphStyle)?.paragraphSpacing == 8)
    #expect((updated[.paragraphStyle] as? NSParagraphStyle)?.lineSpacing == 3)
    let font = try #require(updated[.font] as? UIFont)
    #expect(font.pointSize > UIFont.preferredFont(forTextStyle: .body).pointSize)
    view.apply(json: frame)
    #expect(storage.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? UIColor == .label)
    #expect(view.selectedRange == NSRange(location: 3, length: 2))
}

private let listFrame = frame.replacingOccurrences(of: "paragraph", with: "bulletListItem")

@MainActor private func marker(in view: PenTextView) throws -> CATextLayer {
    view.layoutIfNeeded()
    let decorations = try #require(view.layer.sublayers?.compactMap { $0 as? PenDecorations }.first)
    return try #require(decorations.sublayers?.first as? CATextLayer)
}

@MainActor @Test("AX1: typography and markers follow the view's traits without a new snapshot")
@available(iOS 17.0, *)
func textAndMarkersFollowTraits() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 320, height: 200), textContainer: nil)
    view.traitOverrides.preferredContentSizeCategory = .large
    view.traitOverrides.userInterfaceStyle = .light
    view.updateTraitsIfNeeded()
    view.placeholder = "Write"
    var rendered = [Int]()
    view.onRendered = { rendered.append($0) }
    view.apply(json: listFrame)
    let original = try marker(in: view)
    let hint = try #require(view.subviews.compactMap { $0 as? UILabel }.first { $0.text == "Write" })

    view.traitOverrides.preferredContentSizeCategory = .accessibilityExtraLarge
    view.updateTraitsIfNeeded()
    let larger = try marker(in: view)
    let font = try #require(view.textStorage.attribute(.font, at: 0, effectiveRange: nil) as? UIFont)
    #expect(larger.fontSize > original.fontSize)
    #expect(font.pointSize == larger.fontSize)
    #expect(font.fontDescriptor.symbolicTraits.contains(.traitBold))
    #expect(hint.font.pointSize == larger.fontSize)

    view.traitOverrides.userInterfaceStyle = .dark
    view.updateTraitsIfNeeded()
    let dark = try marker(in: view)
    #expect(dark.foregroundColor != original.foregroundColor)
    #expect(dark.foregroundColor == UIColor.secondaryLabel.resolvedColor(with: view.traitCollection).cgColor)
    #expect(view.selectedRange == NSRange(location: 3, length: 2))
    #expect(view.flush() == 0)
    #expect(rendered == [7])
}

@MainActor @Test("C2: a size change leaves marked text and pending input alone until acknowledgment")
@available(iOS 17.0, *)
func textSizeChangesDuringComposition() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 320, height: 200), textContainer: nil)
    view.traitOverrides.preferredContentSizeCategory = .large
    view.updateTraitsIfNeeded()
    view.apply(json: listFrame)
    let original = try marker(in: view)
    view.setMarkedText("日本", selectedRange: NSRange(location: 2, length: 0))
    view.traitOverrides.preferredContentSizeCategory = .accessibilityExtraLarge
    view.updateTraitsIfNeeded()
    let composing = try marker(in: view)
    #expect(view.markedTextRange != nil)
    #expect(composing === original)
    #expect(view.flush() == 1)
    let pending = try marker(in: view)
    #expect(pending === original)
    #expect(view.text == "Hi 日本")

    let accepted = listFrame.replacingOccurrences(of: "🌍", with: "日本")
        .replacingOccurrences(of: #""ack":0"#, with: #""ack":1"#)
    view.apply(json: accepted)
    let updated = try marker(in: view)
    #expect(updated.fontSize > original.fontSize)
    #expect(view.flush() == 1)
}

@MainActor @Test func selectionChangesKeepMarkerLayersUntilPeerCursorsMove() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 320, height: 200), textContainer: nil)
    view.apply(json: listFrame)
    let original = try marker(in: view)
    let selected = listFrame.replacingOccurrences(of: #""start":3"#, with: #""start":1"#)
    view.apply(json: selected)
    let unchanged = try marker(in: view)
    #expect(view.selectedRange.location == 1)
    #expect(unchanged === original)
    view.apply(json: selected.replacingOccurrences(of: #""end":2"#, with: #""end":1"#))
    let changed = try marker(in: view)
    #expect(changed !== unchanged)
}

@MainActor @Test func staleSnapshotsCannotOverwriteLocalInput() throws {
    let view = PenTextView()
    let state = try snapshot()
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    view.apply(state)
    #expect(view.selectedRange == NSRange(location: 3, length: 2))
    let font = try #require(view.textStorage.attribute(.font, at: 0, effectiveRange: nil) as? UIFont)
    #expect(font.fontDescriptor.symbolicTraits.contains(.traitBold))
    view.insertText("Pen")
    #expect(view.flush() > 0)
    view.apply(state)
    #expect(view.text == "Hi Pen")
    #expect(inputs.map(\.name) == ["Pen"])
}

@MainActor @Test(arguments: [
    ("に", "日本"), ("ni", "你好"), ("ㅎ", "한글"), ("ال", "العربية"), ("e", "e\u{301}cole"), ("न", "नमस्ते")
])
func markedTextDefersRemoteEditsUntilFlush(_ composing: String, _ candidate: String) throws {
    let view = PenTextView()
    var inputs = [Input]()
    var rendered = [Int]()
    view.onInput = { inputs.append($0) }
    view.onRendered = { rendered.append($0) }
    view.apply(state("Hi 🌍", selection: NSRange(location: 3, length: 2)))
    view.setMarkedText(composing, selectedRange: NSRange(location: composing.utf16.count, length: 0))
    try #require(view.markedTextRange != nil)
    view.apply(state("Web Hi 🌍", revision: 2, selection: NSRange(location: 7, length: 2)))
    #expect(view.text == "Hi " + composing)
    #expect(inputs.isEmpty)
    #expect(rendered == [1])
    view.setMarkedText(candidate, selectedRange: NSRange(location: candidate.utf16.count, length: 0))
    let sequence = view.flush()
    #expect(view.markedTextRange == nil)
    #expect(sequence == 1)
    let edit = try #require(inputs.first)
    #expect(edit["start"] as? Int == 3)
    #expect(edit["end"] as? Int == 5)
    #expect((edit["text"] as? String)?.utf16.elementsEqual(candidate.utf16) == true)
    #expect(edit["revision"] as? Int == 1)
    #expect(view.text == "Hi " + candidate)
    let caret = NSRange(location: 7 + candidate.utf16.count, length: 0)
    view.apply(state("Web Hi " + candidate, revision: 3, ack: sequence, selection: caret))
    #expect(view.text == "Web Hi " + candidate)
    #expect(view.selectedRange == caret)
    #expect(rendered == [1, 3])
    #expect(view.flush() == sequence)
    #expect(inputs.count == 1)
}

@MainActor @Test func undoAndRedoRequestPenHistory() throws {
    let view = PenTextView()
    view.apply(state("Original"))
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    let history = try #require(view.undoManager)
    #expect(history.canUndo)
    #expect(history.canRedo)
    history.undo()
    history.redo()
    #expect(inputs.map(\.name) == ["undo", "redo"])
    #expect(view.text == "Original")
}

@MainActor @Test func undoCommitsMarkedTextBeforeRequestingHistory() throws {
    let view = PenTextView()
    view.apply(try snapshot())
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    let history = try #require(view.undoManager)
    history.redo()
    #expect(inputs.isEmpty)
    view.setMarkedText("日", selectedRange: NSRange(location: 1, length: 0))
    history.undo()
    #expect(view.markedTextRange == nil)
    #expect(inputs.map(\.name) == ["日", "undo"])
}

@MainActor @Test func cancelledCompositionRestoresOnlyTheLatestRemoteState() throws {
    let view = PenTextView()
    view.apply(state())
    view.setMarkedText("あ", selectedRange: NSRange(location: 1, length: 0))
    try #require(view.markedTextRange != nil)
    view.apply(state("newer", revision: 3))
    view.apply(state("older", revision: 2))
    view.setMarkedText("", selectedRange: NSRange())
    #expect(view.flush() == 0)
    #expect(view.text == "newer")
}

@MainActor @Test("C2: cancelling marked text cannot recover from a malformed frame with older content")
func cancelledCompositionKeepsSnapshotError() throws {
    let view = PenTextView()
    view.apply(state())
    view.setMarkedText("あ", selectedRange: NSRange(location: 1, length: 0))
    try #require(view.markedTextRange != nil)
    view.apply(state("deferred", revision: 3))
    view.apply(json: "{")
    view.setMarkedText("", selectedRange: NSRange())
    view.flush()
    #expect(view.snapshotError != nil)
    #expect(!view.isEditable)
    view.apply(state("older", revision: 2, ack: view.flush()))
    #expect(view.snapshotError != nil)
    view.apply(state("recovered", revision: 4, ack: view.flush()))
    #expect(view.text == "recovered")
    #expect(view.snapshotError == nil)
    #expect(view.isEditable)
}

@MainActor @Test func reattachedSurfaceContinuesTheCommittedSequence() {
    let view = PenTextView()
    view.apply(state("text", revision: 14, ack: 9))
    view.insertText("new ")
    #expect(view.flush() == 10)
    view.apply(state("outdated", revision: 15, ack: 9))
    #expect(view.text == "new text")
}

@MainActor @Test func remoteSelectionIsProjectedWithoutBecomingALocalEdit() {
    let view = PenTextView()
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    view.apply(state("ship Friday", selection: NSRange(location: 5, length: 6)))
    let shifted = NSRange(location: 9, length: 6)
    view.apply(state("now ship Friday", revision: 2, selection: shifted))
    #expect(view.selectedRange == shifted)
    #expect(view.flush() == 0)
    #expect(inputs.isEmpty)
}

@MainActor @Test("A5: A remote prefix shifts the caret and preserves native text annotations")
func remotePrefixPreservesNativeAttributes() {
    let view = PenTextView()
    view.apply(state("ship teh", selection: NSRange(location: 8, length: 0)))
    let annotation = NSAttributedString.Key("PenAppleTests.Transient")
    view.textStorage.addAttribute(annotation, value: "candidate", range: NSRange(location: 5, length: 3))
    view.apply(state("now ship teh", revision: 2, selection: NSRange(location: 12, length: 0)))
    #expect(view.selectedRange == NSRange(location: 12, length: 0))
    #expect(view.textStorage.attribute(annotation, at: 9, effectiveRange: nil) as? String == "candidate")
    #expect(view.flush() == 0)
}

@MainActor @Test("Native history: UIKit sees new history only after Pen acknowledges the command")
func historyAvailabilityFollowsTheAcceptedSnapshot() throws {
    let view = PenTextView()
    let initial = try snapshot()
    view.apply(initial)
    let history = try #require(view.undoManager)
    var request: Input?
    view.onInput = { request = $0 }
    let changes = HistoryObserver()
    NotificationCenter.default.addObserver(changes, selector: #selector(HistoryObserver.didUndo),
                                          name: .NSUndoManagerDidUndoChange, object: history)
    defer { NotificationCenter.default.removeObserver(changes) }
    history.undo()
    let seq = try #require(request?["seq"] as? Int)
    #expect(request?.name == "undo")
    #expect(request?["revision"] as? Int == initial.revision)
    #expect(seq == 1)
    #expect(view.flush() == seq)
    view.apply(initial)
    #expect(changes.canRedo.isEmpty)
    let result = PenSnapshot(
        text: initial.text, runs: initial.runs, start: initial.start, end: initial.end,
        ack: seq, revision: initial.revision + 1, canUndo: false, canRedo: true, cursors: initial.cursors
    )
    view.apply(result)
    view.apply(result)
    #expect(changes.canRedo == [true])
    #expect(!history.canUndo)
    #expect(history.canRedo)
    #expect(view.text == initial.text)
}

@MainActor private final class HistoryObserver: NSObject {
    var canRedo = [Bool]()
    @objc func didUndo(_ event: Notification) {
        if let history = event.object as? UndoManager { canRedo.append(history.canRedo) }
    }
}

@MainActor @Test func correctionsPublishTheCommittedTextAndSelection() throws {
    let view = PenTextView()
    var inputs = [Input]()
    view.onInput = { inputs.append($0) }
    view.apply(state("teh", selection: NSRange(location: 3, length: 0)))
    let proposed = NSRange(location: 3, length: 0)
    _ = view.textView(view, shouldChangeTextIn: proposed, replacementText: " ")
    view.textStorage.replaceCharacters(in: NSRange(location: 0, length: 3), with: "the ")
    view.selectedRange = NSRange(location: 4, length: 0)
    view.textViewDidChange(view)
    view.flush()
    let input = try #require(inputs.first)
    let start = try #require(input["start"] as? Int), end = try #require(input["end"] as? Int)
    let range = NSRange(location: start, length: end - start)
    #expect(("teh" as NSString).replacingCharacters(in: range, with: input.name) == "the ")
    #expect(input["selectionStart"] as? Int == 4)
    #expect(input["selectionEnd"] as? Int == 4)
    #expect(inputs.count == 1)
}
#endif

#if canImport(UIKit)
@MainActor @Test("N1: an image fills one unit, resizes with the view and clears on removal")
func imageAttachment() async throws {
    let image = UIGraphicsImageRenderer(size: CGSize(width: 720, height: 360)).image { context in
        UIColor.systemTeal.setFill()
        context.fill(CGRect(x: 0, y: 0, width: 720, height: 360))
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: url) }
    try image.pngData()?.write(to: url)
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 352, height: 500), textContainer: nil)
    view.apply(json: """
        {"text":"A\\n\\ufffc\\nB","runs":[],"images":[{"id":"photo","start":2,"alt":"Lake","uri":"\(url.absoluteString)"}],
        "start":2,"end":3,"ack":0,"revision":1,"canUndo":false,"canRedo":false,"cursors":[]}
        """)
    #expect(view.snapshotError == nil)
    func attachment() -> NSTextAttachment? {
        view.textStorage.attribute(.attachment, at: 2, effectiveRange: nil) as? NSTextAttachment
    }
    let deadline = ContinuousClock.now + .seconds(3)
    while attachment()?.bounds.width != 320 && ContinuousClock.now < deadline {
        try await Task.sleep(for: .milliseconds(10))
    }
    #expect(attachment()?.bounds.size == CGSize(width: 320, height: 160))
    #expect(attachment()?.accessibilityLabel == "Lake")
    #expect(view.selectedRange == NSRange(location: 2, length: 1))
    view.frame.size.width = 224
    view.setNeedsLayout()
    view.layoutIfNeeded()
    #expect(attachment()?.bounds.width == 192)
    view.apply(json: frame)
    #expect(attachment() == nil)
}

@MainActor @Test("N1: image moves take priority over attachment gestures but leave the enclosing scroll view alone")
func imageGesturePriority() throws {
    let view = PenTextView(frame: .zero, textContainer: nil)
    let scroll = UIScrollView()
    scroll.addSubview(view)
    let press = try #require(view.gestureRecognizers?.first { $0 is UILongPressGestureRecognizer && $0.delegate is PenImages })
    let images = try #require(press.delegate as? PenImages)
    let lift = UIPanGestureRecognizer()
    view.addGestureRecognizer(lift)
    #expect(images.gestureRecognizer(press, shouldBeRequiredToFailBy: lift))
    #expect(!images.gestureRecognizer(press, shouldBeRequiredToFailBy: scroll.panGestureRecognizer))
}

@MainActor @Test("N1: only photos count toward the paste limit and partial failures",
                 arguments: [(0, 1), (1, 1), (20, 1), (1, 21)])
func importPhoto(textCount: Int, photoCount: Int) async throws {
    let (window, _, view) = try focusedEditor("Hello")
    defer { window.isHidden = true }
    let image = UIGraphicsImageRenderer(size: CGSize(width: 12, height: 8)).image { context in
        context.fill(CGRect(x: 0, y: 0, width: 12, height: 8))
    }
    let source = NSItemProvider(item: image.pngData()! as NSData, typeIdentifier: "public.png")
    let text = NSItemProvider(item: "Caption" as NSString, typeIdentifier: "public.utf8-plain-text")
    var event: [String: Any]?
    view.onInput = { if $0["files"] != nil { event = $0 } }
    view.photos.load(Array(repeating: text, count: textCount) + Array(repeating: source, count: photoCount))
    defer { view.photos.releaseFiles() }
    let deadline = ContinuousClock.now + .seconds(3)
    while view.isImportingImages && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(10)) }
    #expect(event?["partial"] as? Bool == (photoCount > 20))
    let files = try #require(event?["files"] as? [[String: Any]])
    #expect(files.count == min(photoCount, 20))
    let file = try #require(files.first)
    let url = try #require((file["uri"] as? String).flatMap(URL.init(string:)))
    #expect(file["mimetype"] as? String == "image/png")
    #expect(try Data(contentsOf: url) == image.pngData())
    #expect(view.text == "Hello")
}

@MainActor @Test("N1: keep typing during a partial paste and place surviving images at the original caret")
func partialPaste() async throws {
    let (window, _, view) = try focusedEditor("Hello")
    defer { window.isHidden = true }
    let bytes = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).pngData { _ in }
    let good = NSItemProvider(item: bytes as NSData, typeIdentifier: "public.png")
    let broken = NSItemProvider(item: Data([1]) as NSData, typeIdentifier: "public.png")
    var event: [String: Any]?
    view.onInput = { if $0["files"] != nil { event = $0 } }
    view.photos.load([broken, good])
    #expect(view.isImportingImages)
    #expect(view.textView(view, shouldChangeTextIn: view.selectedRange, replacementText: "!"))
    view.insertText("!")
    let deadline = ContinuousClock.now + .seconds(3)
    while view.isImportingImages && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(10)) }
    #expect(view.text == "Hello!")
    #expect(event?["start"] as? Int == 5)
    #expect(event?["partial"] as? Bool == true)
    #expect((event?["files"] as? [[String: Any]])?.count == 1)
}

@MainActor @Test("C2: track the target while Photos is open and ignore a superseded picker")
func pickerConflict() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 320, height: 240), textContainer: nil)
    view.apply(state("abcde", selection: NSRange(location: 1, length: 3)))
    var imports = [Bool]()
    var rejected = 0
    view.onImageImportChange = { imports.append($0) }
    view.onInput = { if ($0["files"] as? [Any])?.isEmpty == true { rejected += 1 } }
    let picker = PHPickerViewController(configuration: PHPickerConfiguration())
    view.photos.beginPicking(picker)
    view.photos.finishIfReady()
    #expect(view.isImportingImages)
    view.apply(state("abPEERcde", revision: 2, selection: NSRange(location: 1, length: 7)))
    #expect(!view.isImportingImages)
    #expect(view.text == "abPEERcde")
    #expect(rejected == 1)
    let next = PHPickerViewController(configuration: PHPickerConfiguration())
    view.photos.beginPicking(next)
    view.photos.picker(picker, didFinishPicking: [])
    #expect(view.isImportingImages)
    view.photos.picker(next, didFinishPicking: [])
    #expect(imports == [true, false, true, false])
    #expect(rejected == 1)
}

@MainActor @Test("C2: a replacement photo cancels an import targeting the old photo")
func changedPhotoDuringImport() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 320, height: 240), textContainer: nil)
    func render(_ revision: Int) {
        view.apply(json: """
            {"text":"\\ufffc","runs":[],"images":[{"id":"photo","revision":\(revision),"start":0,"alt":"Lake"}],
            "start":0,"end":1,"ack":0,"revision":\(revision),"canUndo":false,"canRedo":false,"cursors":[]}
            """)
    }
    render(1)
    var rejected = false
    view.onInput = { rejected = ($0["files"] as? [Any])?.isEmpty == true }
    let bytes = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).pngData { _ in }
    view.photos.load([NSItemProvider(item: bytes as NSData, typeIdentifier: "public.png")])
    #expect(view.isImportingImages)
    render(2)
    #expect(!view.isImportingImages)
    #expect(rejected)
}

@MainActor @Test("N1: cancelling an import releases the editor and drops late completions")
func cancelledPaste() async throws {
    let (window, _, view) = try focusedEditor("Hello")
    defer { window.isHidden = true }
    let bytes = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).pngData { _ in }
    let source = NSItemProvider(item: bytes as NSData, typeIdentifier: "public.png")
    var events = [Bool]()
    view.onImageImportChange = { events.append($0) }
    view.onInput = { #expect($0["files"] == nil) }
    view.photos.load([source])
    view.photos.cancel()
    #expect(!view.isImportingImages)
    #expect(events == [true, false])
    view.photos.load([source])
    view.removeFromSuperview()
    #expect(!view.isImportingImages)
    #expect(events == [true, false, true, false])
}

@MainActor @Test("N1: a corrupt preview reports one failure and accepts refreshed bytes")
func retryImagePreview() async throws {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: url) }
    try Data([1]).write(to: url)
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 352, height: 500), textContainer: nil)
    var failures = [String]()
    view.onImagePreviewError = { id, uri in
        #expect(uri == url.absoluteString)
        failures.append(id)
    }
    let image = """
        {"text":"\\ufffc","runs":[],"images":[{"id":"photo","start":0,"alt":"Lake","width":100,"uri":"\(url.absoluteString)"}],
        "start":0,"end":0,"ack":0,"revision":1,"canUndo":false,"canRedo":false,"cursors":[]}
        """
    view.apply(json: image)
    let deadline = ContinuousClock.now + .seconds(3)
    while failures.isEmpty && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(10)) }
    #expect(failures == ["photo"])
    view.redrawImages()
    view.apply(json: frame)
    try UIGraphicsImageRenderer(size: CGSize(width: 100, height: 80)).pngData { _ in }.write(to: url)
    view.apply(json: image.replacingOccurrences(of: "\"revision\":1", with: "\"revision\":100"))
    func width() -> CGFloat? { (view.textStorage.attribute(.attachment, at: 0, effectiveRange: nil) as? NSTextAttachment)?.bounds.width }
    while width() != 100 && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(10)) }
    #expect(width() == 100)
    #expect(failures == ["photo"])
}
#endif

#if canImport(UIKit)
@MainActor @Test func inlineLabelsShareOneOffsetWithTextAndImages() throws {
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 300, height: 100), textContainer: nil)
    view.apply(json: """
        {"text":"🙂\u{fffc}!\\n\u{fffc}","runs":[{"start":2,"end":3,"atom":{"text":"@Ada","label":"Ada, ada@example.com"},"block":"paragraph","bold":false,"italic":false,"underline":false,"strikethrough":false}],
        "images":[{"id":"image","start":5,"alt":"Flower"}],"start":2,"end":3,"ack":0,"revision":7,"canUndo":false,"canRedo":false,"cursors":[]}
        """)
    #expect(view.textStorage.length == 6)
    #expect(view.selectedRange == NSRange(location: 2, length: 1))
    view.redrawImages()
    let atom = try #require(view.textStorage.attribute(.attachment, at: 2, effectiveRange: nil) as? NSTextAttachment)
    #expect(atom.accessibilityLabel == "Ada, ada@example.com")
    #expect(atom.bounds.width > 20)
    #expect(view.textStorage.attribute(.attachment, at: 5, effectiveRange: nil) != nil)
}
#endif

#if canImport(UIKit)
@MainActor @Test func rtfFormattingExportsInlineWithoutTrustingMarkup() throws {
    let source = NSAttributedString(string: "<Ada> & Sam", attributes: [
        .font: UIFont.boldSystemFont(ofSize: 17),
        .link: URL(string: "https://example.com")!
    ])
    let html = PenClipboard.html(source)
    #expect(html == "<a href=\"https://example.com\"><strong>&lt;Ada&gt; &amp; Sam</strong></a>")
}
#endif

#if canImport(UIKit)
@MainActor @Test func nativeCopyWaitsForItsSelectionAndRespectsNewerCopies() {
    let board = UIPasteboard.withUniqueName()
    defer { UIPasteboard.remove(withName: board.name) }
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 300, height: 100), textContainer: nil)
    view.clipboard = PenClipboard(board: board)
    view.onInput = { _ in }
    func select(_ ack: Int) {
        view.apply(json: """
            {"text":"\u{fffc}","runs":[{"start":0,"end":1,"atom":{"text":"@Ada","label":"Ada"},"block":"paragraph","bold":false,"italic":false,"underline":false,"strikethrough":false}],
            "clipboard":{"plain":"@Ada","html":"<p>@Ada</p>","content":"private-contact"},
            "start":0,"end":\(ack == 0 ? 0 : 1),"ack":\(ack),"revision":\(ack + 1),"canUndo":false,"canRedo":false,"cursors":[]}
            """)
    }
    select(0)
    view.selectedRange = NSRange(location: 0, length: 1)
    view.textViewDidBeginEditing(view)
    view.copy(nil)
    select(1)
    #expect(board.string == "@Ada")
    #expect(view.clipboard.richText()?["content"] == "private-contact")
    view.textViewDidBeginEditing(view)
    view.cut(nil)
    board.string = "newer"
    select(2)
    #expect(board.string == "newer")
    #expect(view.textStorage.length == 1)
}

@MainActor @Test func nativeCopyKeepsPropsPrivateUntilAnotherCopy() throws {
    let board = UIPasteboard.withUniqueName()
    defer { UIPasteboard.remove(withName: board.name) }
    let view = PenTextView(frame: CGRect(x: 0, y: 0, width: 300, height: 100), textContainer: nil)
    view.clipboard = PenClipboard(board: board)
    view.apply(json: """
        {"text":"\u{fffc}","runs":[{"start":0,"end":1,"atom":{"text":"@Ada","label":"Ada, ada@example.com"},"block":"paragraph","bold":false,"italic":false,"underline":false,"strikethrough":false}],
        "clipboard":{"plain":"@Ada","html":"<p>@Ada</p>","content":"private-contact"},
        "start":0,"end":1,"ack":0,"revision":7,"canUndo":false,"canRedo":false,"cursors":[]}
        """)
    view.copy(nil)
    #expect(board.string == "@Ada")
    let data = try #require(board.data(forPasteboardType: "public.html"))
    #expect(String(data: data, encoding: .utf8) == "<p>@Ada</p>")
    var input: [String: Any] = [:]
    view.onInput = { input = $0 }
    view.paste(nil)
    let paste = try #require(input["paste"] as? [String: String])
    #expect(paste["content"] == "private-contact")
    #expect(input["start"] as? Int == 0)
    #expect(input["end"] as? Int == 1)
    let other = PenTextView(frame: view.frame, textContainer: nil)
    other.clipboard = view.clipboard
    other.onInput = { input = $0 }
    other.apply(json: """
        {"text":"","runs":[],"clipboardScope":"new-session","start":0,"end":0,
        "ack":0,"revision":1,"canUndo":false,"canRedo":false,"cursors":[]}
        """)
    other.paste(nil)
    let external = try #require(input["paste"] as? [String: String])
    #expect(external["content"] == nil)
    #expect(external["html"] == "<p>@Ada</p>")
    #expect(external["plain"] == "@Ada")
    #expect(view.clipboard.richText()?["content"] == "private-contact")
    board.string = "@Ada"
    #expect(view.clipboard.richText()?["content"] == nil)
}
#endif
