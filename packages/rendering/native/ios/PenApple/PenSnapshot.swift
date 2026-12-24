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

    #if canImport(UIKit)
    var clipboard: Clipboard?
    var clipboardScope: String?
    #endif
    var images: [Image]?
    struct Image: Decodable, Equatable, Sendable {
        let start: Int
        let id: String
        let revision: Int?
        let alt: String
        let width: CGFloat?
        let uri: String?
    }

    var textStyle: TextStyle?

    struct TextStyle: Decodable, Equatable, Sendable {
        let fontFamily: String?
        let fontSize: Double?
        let lineSpacing: Double?
        let paragraphSpacing: Double?
        let listIndent: Double?
        let color: String?
        let linkColor: String?
        let placeholderColor: String?
    }

    struct Run: Decodable, Equatable, Sendable {
        let start: Int
        let end: Int
        let block: String
        let bold: Bool
        let italic: Bool
        let underline: Bool
        let strikethrough: Bool
        let textAlignment: String?
        let textColor: String?
        let backgroundColor: String?
        struct Atom: Decodable, Equatable, Sendable {
            let text: String
            let label: String
        }
        let atom: Atom?
        let code: Bool?
        let link: String?
        let level: Int?
        let indent: Int?
        let index: Int?
    }

    struct Cursor: Decodable, Equatable, Sendable {
        let start: Int
        let end: Int
        let color: String
    }
}
