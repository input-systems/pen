import Foundation

/// One frame of the Pen document as the text view displays it. Offsets count UTF-16 units.
public struct PenSnapshot: Decodable, Sendable {
    public let text: String
    let runs: [Run]
    let start: Int
    let end: Int
    let ack: Int
    let revision: Int
    let canUndo: Bool
    let canRedo: Bool
    let cursors: [Cursor]

    struct Run: Decodable, Equatable, Sendable {
        let start: Int
        let end: Int
        let block: String
        let bold: Bool
        let italic: Bool
        let underline: Bool
        let strikethrough: Bool
        let link: String?
        let level: Int?
        let indent: Int?
        let index: Int?
    }

    struct Cursor: Decodable, Sendable {
        let start: Int
        let end: Int
        let color: String
    }
}
