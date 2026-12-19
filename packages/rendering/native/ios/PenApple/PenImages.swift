#if canImport(UIKit)
import UIKit
import ImageIO

@MainActor
final class PenImages: NSObject, UIGestureRecognizerDelegate {
    private unowned let view: PenTextView
    private var width: CGFloat = 0
    private var displayed = false
    private var thumbnails: [String: UIImage] = [:]
    private var requests: [String: Task<Void, Never>] = [:]
    private var failed = Set<String>()
    private var dragging: String?
    private let marker = UIView()
    var widthChanged: Bool { width != view.bounds.width && !(view.rendered?.images ?? []).isEmpty }

    init(view: PenTextView) {
        self.view = view
    }

    func apply(_ images: [PenSnapshot.Image]) {
        if images.isEmpty && !displayed { return }
        displayed = !images.isEmpty
        width = view.bounds.width
        let live = Set(images.compactMap(\.uri))
        for (uri, request) in requests where !live.contains(uri) {
            request.cancel()
            requests[uri] = nil
        }
        failed.formIntersection(live)
        thumbnails = thumbnails.filter { live.contains($0.key) }
        let storage = view.textStorage
        storage.removeAttribute(.attachment, range: NSRange(location: 0, length: storage.length))
        let available = max(1, width - view.textContainerInset.left - view.textContainerInset.right)
        for image in images where image.start >= 0 && image.start < storage.length {
            guard (storage.string as NSString).character(at: image.start) == 0xfffc else { continue }
            let attachment = NSTextAttachment()
            attachment.accessibilityLabel = image.alt.isEmpty ? "Image" : image.alt
            if let uri = image.uri, let url = URL(string: uri), url.isFileURL {
                if let thumbnail = thumbnails[uri] {
                    attachment.image = thumbnail
                    let size = thumbnail.size
                    let w = min(available, image.width ?? size.width, available * 2 * size.width / max(size.height, 1))
                    attachment.bounds.size = CGSize(width: w, height: w * size.height / max(size.width, 1))
                } else if requests[uri] == nil && !failed.contains(uri) {
                    requests[uri] = Task { [weak self] in
                        let result = await Task.detached(priority: .userInitiated) { () -> CGImage? in
                            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
                            let options: [CFString: Any] = [
                                kCGImageSourceCreateThumbnailFromImageAlways: true,
                                kCGImageSourceCreateThumbnailWithTransform: true,
                                kCGImageSourceThumbnailMaxPixelSize: 1280,
                                kCGImageSourceShouldCacheImmediately: true
                            ]
                            return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
                        }.value
                        guard !Task.isCancelled, let self else { return }
                        self.requests[uri] = nil
                        guard let result else {
                            self.failed.insert(uri)
                            if let current = self.view.rendered?.images?.first(where: { $0.uri == uri }) {
                                self.view.onImagePreviewError?(current.id, uri)
                            }
                            return
                        }
                        self.thumbnails[uri] = UIImage(cgImage: result)
                        self.view.redrawImages()
                    }
                }
            }
            if attachment.image == nil {
                attachment.image = UIImage(systemName: "photo")
                attachment.bounds.size = CGSize(width: 44, height: 36)
            }
            storage.addAttribute(.attachment, value: attachment, range: NSRange(location: image.start, length: 1))
        }
    }

    func installGestures() {
        let tap = UITapGestureRecognizer(target: self, action: #selector(selectImage(_:)))
        let press = UILongPressGestureRecognizer(target: self, action: #selector(moveImage(_:)))
        press.minimumPressDuration = 0.25
        for gesture in [tap, press] as [UIGestureRecognizer] {
            gesture.delegate = self
            view.addGestureRecognizer(gesture)
        }
        marker.backgroundColor = view.tintColor
        marker.isUserInteractionEnabled = false
    }

    private func image(at point: CGPoint) -> PenSnapshot.Image? {
        guard let snapshot = view.rendered, let position = view.closestPosition(to: point) else { return nil }
        let index = view.offset(from: view.beginningOfDocument, to: position)
        return snapshot.images?.first { image in
            guard (image.start ... image.start + 1).contains(index),
                  let start = view.position(from: view.beginningOfDocument, offset: image.start),
                  let end = view.position(from: start, offset: 1),
                  let range = view.textRange(from: start, to: end) else { return false }
            return view.firstRect(for: range).insetBy(dx: -4, dy: -4).contains(point)
        }
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        view.isEditable && image(at: touch.location(in: view)) != nil
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        // On images, let Pen start moving the block before UIKit lifts the attachment or opens its menu.
        guard other.view === view, other.delegate !== self else { return false }
        return gestureRecognizer is UILongPressGestureRecognizer || other is UILongPressGestureRecognizer || other is UITapGestureRecognizer
    }

    @objc private func selectImage(_ gesture: UITapGestureRecognizer) {
        guard let image = image(at: gesture.location(in: view)) else { return }
        view.becomeFirstResponder()
        view.selectedRange = NSRange(location: image.start, length: 1)
    }

    @objc private func moveImage(_ gesture: UILongPressGestureRecognizer) {
        let point = gesture.location(in: view)
        if gesture.state == .began {
            guard let image = image(at: point) else { return }
            dragging = image.id
            view.addSubview(marker)
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
        defer {
            if gesture.state != .began && gesture.state != .changed {
                marker.removeFromSuperview()
                dragging = nil
            }
        }
        guard let id = dragging, let position = view.closestPosition(to: point) else { return }
        marker.frame = view.caretRect(for: position).insetBy(dx: -1, dy: 0)
        if gesture.state == .ended {
            let at = view.offset(from: view.beginningOfDocument, to: position)
            view.send(["start": at, "end": at, "moveImage": id])
        }
    }
}
#endif
