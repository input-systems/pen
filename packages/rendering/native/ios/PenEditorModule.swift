import ExpoModulesCore

public final class PenEditorModule: Module {
    public func definition() -> ModuleDefinition {
        Name("PenEditor")

        View(PenEditorView.self) {
            Events("onImageImportChange", "onImagePreviewError", "onPenInput", "onPenFocus", "onPenBlur", "onRendered", "onContentHeightChange")

            Prop("snapshot") { (view: PenEditorView, snapshot: String) in
                view.editor.apply(json: snapshot)
            }
            Prop("acceptsImages") { (view: PenEditorView, enabled: Bool) in
                view.editor.acceptsImages = enabled
            }
            AsyncFunction("cancelImageImport") { (view: PenEditorView) in
                view.editor.cancelImageImport()
            }
            AsyncFunction("pickImages") { (view: PenEditorView) in
                view.editor.pickImages()
            }
            Prop("autoFocus") { (view: PenEditorView, autoFocus: Bool) in
                view.focusOnMount = autoFocus
            }
            Prop("scrollEnabled") { (view: PenEditorView, enabled: Bool?) in
                view.editor.isScrollEnabled = enabled ?? true
            }
            Prop("placeholder") { (view: PenEditorView, placeholder: String?) in
                view.editor.placeholder = placeholder
            }
            Prop("editorLabel") { (view: PenEditorView, label: String?) in
                view.editor.accessibilityLabel = label
            }
            AsyncFunction("focus") { (view: PenEditorView) in
                view.editor.becomeFirstResponder()
            }
            AsyncFunction("blur") { (view: PenEditorView) in
                view.editor.resignFirstResponder()
            }
            AsyncFunction("flush") { (view: PenEditorView) throws -> Int in
                if let error = view.editor.snapshotError { throw error }
                guard !view.editor.isImportingImages else { throw CocoaError(.userCancelled) }
                return view.editor.flush()
            }
        }
    }
}

final class PenEditorView: ExpoView {
    let editor = PenTextView()
    var focusOnMount = false { didSet { setNeedsLayout() } }
    private var didFocus = false
    let onImageImportChange = EventDispatcher()
    let onImagePreviewError = EventDispatcher()
    let onPenInput = EventDispatcher()
    let onPenFocus = EventDispatcher()
    let onPenBlur = EventDispatcher()
    let onRendered = EventDispatcher()
    let onContentHeightChange = EventDispatcher()

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        editor.onImageImportChange = { [weak self] in self?.onImageImportChange(["loading": $0]) }
        editor.onImagePreviewError = { [weak self] in self?.onImagePreviewError(["id": $0, "uri": $1]) }
        editor.onInput = { [weak self] in self?.onPenInput($0) }
        editor.onFocus = { [weak self] in self?.onPenFocus() }
        editor.onBlur = { [weak self] in self?.onPenBlur() }
        editor.onContentHeightChange = { [weak self] height in
            self?.onContentHeightChange(["height": height])
        }
        editor.onRendered = { [weak self] revision in self?.onRendered(["revision": revision]) }
        addSubview(editor)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        editor.frame = bounds
        if focusOnMount && !didFocus && window != nil && !bounds.isEmpty {
            didFocus = true
            editor.becomeFirstResponder()
        }
    }
}
