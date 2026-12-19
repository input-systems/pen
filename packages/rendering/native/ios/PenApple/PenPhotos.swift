#if canImport(UIKit)
import PhotosUI
import UniformTypeIdentifiers
import ImageIO

@MainActor
final class PenPhotos: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private static let imageLimit = 20
    private unowned let view: PenTextView
    private var activePicker: PHPickerViewController?
    private(set) var loading = false
    private var temporary: [URL] = []
    private var pending: [NSItemProvider] = []
    private var files: [Photo] = []
    private var range = NSRange()
    private var selectedImages: [PenSnapshot.Image] = []
    private var total = 0
    private var request: UUID?
    private var progress: Progress?
    private var timeout: Task<Void, Never>?

    // The host moves accepted files before acknowledging the frame.
    func releaseFiles() {
        for url in temporary { try? FileManager.default.removeItem(at: url) }
        temporary.removeAll()
    }

    deinit {
        progress?.cancel()
        timeout?.cancel()
        for url in temporary + files.map(\.url) { try? FileManager.default.removeItem(at: url) }
    }

    init(view: PenTextView) {
        self.view = view
    }

    func pick() {
        guard !loading, var presenter = view.window?.rootViewController else { return }
        while let next = presenter.presentedViewController { presenter = next }
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selection = .ordered
        config.selectionLimit = Self.imageLimit
        config.preferredAssetRepresentationMode = .compatible
        let picker = PHPickerViewController(configuration: config)
        beginPicking(picker)
        if presenter.isBeingDismissed, let parent = presenter.presentingViewController, let transition = presenter.transitionCoordinator {
            transition.animate(alongsideTransition: nil) { [weak self] _ in
                guard self?.activePicker === picker else { return }
                parent.present(picker, animated: true)
            }
        } else {
            presenter.present(picker, animated: true)
        }
    }

    func beginPicking(_ picker: PHPickerViewController) {
        activePicker = picker
        picker.delegate = self
        picker.presentationController?.delegate = self
        captureTarget()
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard picker === activePicker else { return }
        activePicker = nil
        picker.dismiss(animated: true)
        guard !results.isEmpty else { cancel(); return }
        read(results.map(\.itemProvider))
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        if presentationController.presentedViewController === activePicker { cancel() }
    }

    func load(_ providers: [NSItemProvider]) {
        guard !loading else { return }
        let images = providers.filter { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
        guard !images.isEmpty else { return }
        captureTarget()
        read(images)
    }

    private func captureTarget() {
        range = view.selectedRange
        selectedImages = imagesInRange(view.rendered?.images)
        loading = true
        view.onImageImportChange?(true)
    }

    private func read(_ images: [NSItemProvider]) {
        total = images.count
        pending = Array(images.prefix(Self.imageLimit))
        next()
    }

    // Keep a paste anchored before later typing. Never overwrite an edit in the selected text.
    func track(_ change: PenEdit) {
        guard loading else { return }
        if change.range.location >= NSMaxRange(range) { return }
        if NSMaxRange(change.range) <= range.location {
            range.location += change.text.utf16.count - change.range.length
        } else {
            reject()
        }
    }

    // Different photos share the same replacement character in the text view.
    func trackImages(_ images: [PenSnapshot.Image]?) {
        guard loading, range.length > 0 else { return }
        let current = imagesInRange(images)
        if !selectedImages.elementsEqual(current, by: { $0.id == $1.id && $0.revision == $1.revision }) {
            reject()
        }
    }

    private func imagesInRange(_ images: [PenSnapshot.Image]?) -> [PenSnapshot.Image] {
        (images ?? []).filter { NSLocationInRange($0.start, range) }
    }

    private func reject() {
        cancel()
        view.send(["start": 0, "end": 0, "files": []])
    }

    func cancel() {
        guard loading else { return }
        loading = false
        let picker = activePicker
        activePicker = nil
        picker?.dismiss(animated: true)
        selectedImages.removeAll()
        request = nil
        timeout?.cancel()
        timeout = nil
        progress?.cancel()
        progress = nil
        pending.removeAll()
        for file in files { try? FileManager.default.removeItem(at: file.url) }
        files.removeAll()
        view.onImageImportChange?(false)
    }

    private func next() {
        guard !pending.isEmpty else { finishIfReady(); return }
        let provider = pending.removeFirst()
        let id = UUID()
        request = id
        timeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(60)) } catch { return }
            guard let self, self.request == id else { return }
            self.progress?.cancel()
            self.completed(id, nil)
        }
        progress = provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] data, _ in
            Task.detached(priority: .userInitiated) { [weak self] in
                let photo = data.flatMap(Photo.init)
                await MainActor.run { [weak self] in
                    guard let self, self.request == id else {
                        if let photo { try? FileManager.default.removeItem(at: photo.url) }
                        return
                    }
                    self.completed(id, photo)
                }
            }
        }
    }

    private func completed(_ id: UUID, _ photo: Photo?) {
        guard request == id else { return }
        request = nil
        timeout?.cancel()
        timeout = nil
        progress = nil
        if let photo { files.append(photo) }
        next()
    }

    func finishIfReady() {
        guard loading, activePicker == nil, request == nil, pending.isEmpty, view.markedTextRange == nil else { return }
        guard view.window != nil else { cancel(); return }
        loading = false
        selectedImages.removeAll()
        temporary.append(contentsOf: files.map(\.url))
        let payload = files.map(\.payload)
        files.removeAll()
        view.send(["start": range.location, "end": NSMaxRange(range), "files": payload, "partial": payload.count < total])
        view.onImageImportChange?(false)
    }

    private struct Photo: Sendable {
        let url: URL
        let type: String
        let size: Int
        var payload: [String: Any] {
            ["uri": url.absoluteString, "name": url.lastPathComponent, "mimetype": type, "size": size]
        }

        nonisolated init?(_ data: Data) {
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let id = CGImageSourceGetType(source), let format = UTType(id as String) else { return nil }
            let bytes: Data
            let output: UTType
            if [UTType.jpeg, .gif, .png, .webP].contains(format) {
                bytes = data
                output = format
            } else {
                let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceThumbnailMaxPixelSize: 4096, kCGImageSourceCreateThumbnailWithTransform: true]
                guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
                      let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.92) else { return nil }
                bytes = jpeg
                output = .jpeg
            }
            guard let ext = output.preferredFilenameExtension, let mime = output.preferredMIMEType else { return nil }
            guard let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
            let directory = cache.appendingPathComponent("pen-image-imports", isDirectory: true)
            url = directory.appendingPathComponent("Photo-\(UUID().uuidString).\(ext)")
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                try bytes.write(to: url, options: [.atomic, .completeFileProtection])
            } catch { return nil }
            type = mime
            size = bytes.count
        }
    }
}
#endif
