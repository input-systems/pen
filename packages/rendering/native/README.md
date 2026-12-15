# @input/pen-native

Render a Pen editor in a native text view. The root entry maps text, selection, formatting and collaborator updates. The React Native entry connects it to a UIKit editor through Expo on iOS 16.4 or newer.

## Benchmark

After building the package, run `node benchmark.mjs` from this directory. The script measures 50 selection changes, single-character inserts and remote Yjs updates after 10 warmups at each document size. It includes snapshot serialization. UIKit layout, the Expo bridge and network latency are outside this measurement.

## Install

```sh
pnpm add @input/pen-native @input/pen-core @input/pen-types
```

For the iOS component use Expo SDK 58, React 19 and React Native 0.88. Rebuild the native app after adding this module. The root entry does not load React Native or Expo. Resolve the same Pen core as the editor so both share its command registry. Collaborator cursors appear when the editor has `@input/pen-multiplayer` installed.

## React Native

```tsx
import type { Editor } from "@input/pen-types";
import { PenEditor, type PenEditorRef } from "@input/pen-native/react-native";
import { useRef } from "react";
import { Alert, Button, View } from "react-native";

export function Note({ editor, save }: { editor: Editor; save: () => void }) {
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

## Options

Pass a ready editor with the command registry installed. The host owns the editor lifetime. The view starts unfocused unless `autoFocus` is set. Supply `placeholder`, `accessibilityLabel`, `style`, `onFocus`, `onBlur` and `onFormatChange` as needed.

Use `textStyle` to set the body font (`fontFamily` is an installed font name), `fontSize`, `lineSpacing`, `paragraphSpacing`, `listIndent`, `color`, `linkColor` and `placeholderColor`. Sizes use points and the font scales with Dynamic Type. Omitted values keep iOS defaults. View layout stays in `style`.

```tsx
import type { Editor } from "@input/pen-types";
import { PenEditor } from "@input/pen-native/react-native";

export function StyledNote({ editor }: { editor: Editor }) {
  return (
    <PenEditor
      editor={editor}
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

The optional resolver maps document color names to React Native color strings for `textColor` and `backgroundColor`. Explicit document colors override the host palette, including on links. Presentation changes leave document content, selection and history intact.

For a host that can become read-only while mounted, pass a `canEdit` function. It defaults to allowing edits. Pen calls the latest one when each replacement, history request, format or flush arrives, including keyboard events already in flight. The host owns the read-only UI.

The ref supports focus, blur, formatting and links. System undo and redo commit marked text before invoking Pen history. Await `flush()` to finish keyboard composition and wait for the accepted frame to appear. It resolves to `true` when that frame shows another writer's change the view had not displayed when `flush()` was called, such as a collaborator's edit held back during composition, so the host can let the user review it before sending. If the editor rejects an edit, the view cannot decode the frame, the editor detaches or the view does not answer within two seconds, the promise rejects. Keep the document open and let the user review the corrected text before retrying.

## Other native hosts

Import `createNativeSurface` from `@input/pen-native`. Bind one surface to a view with `createNativeSurface(editor, canEdit)`. The second argument is optional. Subscribe to changes, render `getSnapshot().native` and report each displayed revision through `rendered`. Pass each `NativeInput` to `receive`. Selections, replacements and history requests share one increasing sequence number and include the displayed revision. The returned snapshot acknowledges the last processed input, including a history request that changed nothing. An acknowledgment lets the view redraw even when the editor rejected an edit. Await `flush(sequence)`, or a promise of it, to wait until that input is accepted and its frame rendered. It resolves to whether that frame shows another writer's change the view had not rendered when `flush` was called. Ranges use UTF-16 offsets. Unsubscribe when the view detaches.

The Swift package in `ios/` exposes `PenTextView`, `PenSnapshot` and `PenEdit` independently of Expo. `PenTextView.onInput` delivers each input as the `NativeInput` dictionary for `receive`. Only inline text blocks are editable. Hosts present other block types separately.

## Documentation

The Pen docs cover editor setup at `#/getting-started`. See `api-report.md` for the public entry points.

## License

MIT © Input Systems B.V. See [LICENSE.md](./LICENSE.md).
