import Foundation

/// A replacement of a UTF-16 range in the text Pen last acknowledged.
public struct PenEdit: Sendable {
    public let range: NSRange
    public let text: String

    // dictation and marked text may bypass shouldChangeTextIn
    // in repeated text prefer the actual input range to an equivalent splice in another run
    static func difference(from original: String, to updated: String, proposed: PenEdit? = nil) -> PenEdit? {
        guard !original.utf16.elementsEqual(updated.utf16) else { return nil }
        let old = original as NSString
        let new = updated as NSString
        if let proposed, NSMaxRange(proposed.range) <= old.length,
           old.replacingCharacters(in: proposed.range, with: proposed.text).utf16.elementsEqual(updated.utf16) {
            return proposed
        }

        var start = 0
        let limit = min(old.length, new.length)
        while start < limit, old.character(at: start) == new.character(at: start) {
            start += 1
        }
        if start > 0, UTF16.isLeadSurrogate(old.character(at: start - 1)) {
            start -= 1
        }
        var tail = 0
        while tail < limit - start, old.character(at: old.length - 1 - tail) == new.character(at: new.length - 1 - tail) {
            tail += 1
        }
        if tail > 0, UTF16.isTrailSurrogate(old.character(at: old.length - tail)) {
            tail -= 1
        }
        return PenEdit(
            range: NSRange(location: start, length: old.length - start - tail),
            text: new.substring(with: NSRange(location: start, length: new.length - start - tail))
        )
    }
}
