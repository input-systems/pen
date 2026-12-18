# @input/pen-native

**Pen** — rich text on iOS 16.4+ via UIKit or Expo

**Your app** — toolbar, images, tables, storage, sync

## Install

Expo SDK 58 · React 19 · React Native 0.88 · [Development build](https://docs.expo.dev/develop/development-builds/introduction/)

Expo Go does not include Pen.

```sh
pnpm add @input/pen-native @input/pen-core @input/pen-schema @input/pen-types @input/pen-undo yjs
pnpm expo install expo-dev-client expo-crypto react-native-safe-area-context
```

<details>
<summary>Before publication</summary>

Install local Native and Core archives from the same checkout. Point the root `pnpm.overrides["@input/pen-core"]` at that Core archive so all extensions share one copy. Remove the override after publication.

</details>

<details>
<summary>Metro setup for Yjs</summary>

In `metro.config.js`, route Yjs’s `lib0/webcrypto` import to `expo-crypto` on iOS.

```cjs
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const expoCrypto = require.resolve("expo-crypto");
const previous = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, name, platform) => {
  if (
    platform === "ios" &&
    name === "lib0/webcrypto" &&
    /\/lib0\/(dist\/)?random\.[cm]?js$/.test(context.originModulePath)
  ) {
    return { type: "sourceFile", filePath: expoCrypto };
  }
  return (previous ?? context.resolveRequest)(context, name, platform);
};

module.exports = config;
```

Restart Metro and rebuild with `pnpm expo run:ios`.

</details>

## React Native

One ready editor per document. Remount on document changes with `<Note key={noteId} />`.

By default the editor scrolls inside the height you give it. Set `scrollEnabled={false}` to let the whole page scroll together. Pen grows with the text and reveals the caret in the parent scroll view. The host handles keyboard insets. Use `minHeight` to leave room to tap an empty editor.

To switch back, set `scrollEnabled` to `true` or omit it. The same editor uses the height from your layout again.

```tsx
import { PenEditor } from "@input/pen-native/react-native";
import type { Editor } from "@input/pen-types";
import { ScrollView } from "react-native";

export function NotePage({ editor }: { editor: Editor }) {
  return (
    <ScrollView>
      <PenEditor
        editor={editor}
        scrollEnabled={false}
        style={{ minHeight: 96 }}
      />
    </ScrollView>
  );
}
```

<details>
<summary>App.ios.tsx · Editor with undo</summary>

```tsx
import { createHeadlessEditor } from "@input/pen-core";
import { PenEditor } from "@input/pen-native/react-native";
import { createDefaultSchema } from "@input/pen-schema";
import type { Editor } from "@input/pen-types";
import { undoExtension } from "@input/pen-undo";
import { useEffect, useState } from "react";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

export default function App() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1 }}>
        <Note />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Note() {
  const [editor, setEditor] = useState<Editor>();

  useEffect(() => {
    const note = createHeadlessEditor({
      schema: createDefaultSchema(),
      documentProfile: "structured",
      extensions: [undoExtension()],
    });
    let active = true;
    void note.whenReady().then(() => {
      if (active) setEditor(note);
    });
    return () => {
      active = false;
      void note.destroy();
    };
  }, []);

  if (!editor) return null;
  return (
    <PenEditor
      editor={editor}
      accessibilityLabel="Note"
      placeholder="Write a note…"
      style={{ height: 240 }}
    />
  );
}
```

</details>

<details>
<summary>How typing works</summary>

```text
PenTextView                    Native surface                  Pen Core + Yjs
    │  edit (seq 7, rev 12)          │                              │
    ├───────────────────────────────►│  command                     │
    │                                ├─────────────────────────────►│
    │                                │  commit                      │
    │  frame (ack 7, rev 13)         │◄─────────────────────────────┤
    │◄───────────────────────────────┤                              │
    │  rendered(13)                  │                              │
    ├───────────────────────────────►│                              │
```

UIKit holds incoming frames until keyboard composition finishes.

</details>

## Save

Await `flush()` before saving, sending or closing.

| Result   | Action                                          |
| -------- | ----------------------------------------------- |
| `false`  | Save if the same editor is still mounted.       |
| `true`   | Review the newly visible remote edit first.     |
| Rejected | Keep the document open and check the last edit. |

<details>
<summary>Save example</summary>

```tsx
import type { Editor } from "@input/pen-types";
import { PenEditor, type PenEditorRef } from "@input/pen-native/react-native";
import { useRef } from "react";
import { Alert, Button, View } from "react-native";

type Props = { editor: Editor; save: () => void };

export function SaveNote({ editor, save }: Props) {
  const view = useRef<PenEditorRef>(null);
  return (
    <View style={{ flex: 1 }}>
      <PenEditor
        ref={view}
        editor={editor}
        accessibilityLabel="Note"
        style={{ flex: 1 }}
      />
      <Button
        title="Save"
        onPress={async () => {
          const mounted = view.current;
          if (!mounted) return;
          try {
            if (await mounted.flush()) {
              Alert.alert(
                "Someone else just edited this note. Review it before saving.",
              );
              return;
            }
          } catch {
            Alert.alert("Check your latest edit before saving.");
            return;
          }
          if (view.current === mounted) save();
        }}
      />
    </View>
  );
}
```

</details>

## Options

| Prop            | Purpose                                    | Default                                 |
| --------------- | ------------------------------------------ | --------------------------------------- |
| `autoFocus`     | Focus on mount                             | Off                                     |
| `canEdit`       | Allow edits, formatting, history and flush | Allowed                                 |
| `scrollEnabled` | Scroll inside the editor                   | On                                      |
| `style`         | View layout                                | Bound the height for internal scrolling |
| `textStyle`     | Fonts, spacing, indentation and colors     | iOS defaults                            |
| `resolveColor`  | Map document colors to React Native colors | Use document colors directly            |

**Ref** — `focus()`, `blur()`, `toggleFormat()`, `setLink()`, `flush()`

Set `placeholder` to show a hint while the editor is empty. The hint follows the block’s font, alignment and indentation, including lists and quotes.

<details>
<summary>Styling example</summary>

```tsx
import type { Editor } from "@input/pen-types";
import { PenEditor } from "@input/pen-native/react-native";

export function StyledNote({ editor }: { editor: Editor }) {
  return (
    <PenEditor
      editor={editor}
      style={{ height: 240 }}
      textStyle={{
        fontSize: 17,
        lineSpacing: 2,
        paragraphSpacing: 6,
        linkColor: "#136aca",
      }}
      resolveColor={(value, mark) => {
        if (value !== "accent") return value;
        return mark === "textColor" ? "#136aca" : "#deefff";
      }}
    />
  );
}
```

</details>

## Other native hosts

`createNativeSurface(editor, canEdit?)` works without Expo. Pen Core runs in JavaScript.

1. Subscribe and draw `getSnapshot().native`.
2. Forward input to `receive` with UTF-16 offsets, the displayed revision and an increasing sequence number.
3. Report each displayed revision via `rendered`.
4. Await `flush(sequence)` before saving. Unsubscribe on detach.

**Swift** — `PenTextView` supports Swift 6. The Expo adapter uses Swift 5 mode due to actor isolation errors in Expo Modules Core 58.2.0.

## Documentation

[Getting started](https://input-systems.github.io/pen/#/getting-started) · [API report](https://github.com/input-systems/pen/blob/main/packages/rendering/native/api-report.md)

- **UIKit tests** — open `ios/Package.swift` in Xcode and run PenApple on an iPhone simulator.
- **JS benchmark** — run `node packages/rendering/native/benchmark.mjs` from the built repo. Excludes Expo and UIKit.

## License

MIT © Input Systems B.V. See [LICENSE.md](./LICENSE.md).
