#if canImport(UIKit)
import UIKit

/// Sends UIKit undo and redo to Pen history. UIKit revalidates its editing menu on the completion notification, posted once the new Pen history is visible.
final class PenHistory: UndoManager {
    weak var view: PenTextView?
    private var completions: [Notification.Name] = []

    override init() {
        super.init()
        disableUndoRegistration()
    }

    override var canUndo: Bool { view?.rendered?.canUndo == true }
    override var canRedo: Bool { view?.rendered?.canRedo == true }

    override func undo() { if canUndo { request(undo: true) } }
    override func redo() { if canRedo { request(undo: false) } }

    // marked text commits first so the request follows the edit that produced it
    private func request(undo: Bool) {
        guard let view else { return }
        view.flush()
        NotificationCenter.default.post(name: undo ? .NSUndoManagerWillUndoChange : .NSUndoManagerWillRedoChange, object: self)
        completions.append(undo ? .NSUndoManagerDidUndoChange : .NSUndoManagerDidRedoChange)
        view.send(["history": undo ? "undo" : "redo"])
    }

    func complete() -> Bool {
        let notifications = completions
        completions.removeAll()
        for name in notifications { NotificationCenter.default.post(name: name, object: self) }
        return !notifications.isEmpty
    }
}
#endif
