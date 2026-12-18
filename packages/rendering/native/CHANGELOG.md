# @input/pen-native

## 0.7.0

### Patch Changes

- Updated dependencies [[`89a7e79`](https://github.com/input-systems/pen/commit/89a7e797af8cf99c3f6546a58bfb9bde198461f0)]:
  - @input/pen-types@0.7.0
  - @input/pen-core@0.7.0

## 0.6.3

### Patch Changes

- [#161](https://github.com/input-systems/pen/pull/161) [`a3b1b11`](https://github.com/input-systems/pen/commit/a3b1b11dd456bd28cb97b90aa02899be6c848db8) Thanks [@MatteoGauthier](https://github.com/MatteoGauthier)! - Set `scrollEnabled={false}` on `PenEditor` to grow with its text and keep the caret visible inside a parent scroll view.

  Breaking: no

- [#162](https://github.com/input-systems/pen/pull/162) [`f0029f7`](https://github.com/input-systems/pen/commit/f0029f799bec1242705748264ff4599e71641249) Thanks [@MatteoGauthier](https://github.com/MatteoGauthier)! - Align the iOS editor placeholder with the first insertion point so bullets, numbers and quote bars no longer overlap it.

  Breaking: no

- Updated dependencies []:
  - @input/pen-core@0.6.3
  - @input/pen-types@0.6.3

## 0.6.2

### Patch Changes

- Updated dependencies [[`6768786`](https://github.com/input-systems/pen/commit/676878654f7a1399e0e6b07d3be71d1a0eaacc53)]:
  - @input/pen-core@0.6.2
  - @input/pen-types@0.6.2

## 0.6.1

### Patch Changes

- 32ca84c: Add a native text surface and an Expo binding for iOS. The UIKit editor uses Pen commands, selection, undo, and collaborator updates from the host editor.

  `flush()` resolves to `true` when the frame it waited for shows another writer's change the view had not rendered yet. Its deadline covers the native call. Stale native input follows paragraphs another writer split, joined or moved, and is refused when the moved text has no known place. Multiline paste applies as one change.

  Keep pending input in the right paragraph when identical paragraphs trade places. Render document alignment, inline code and colors. Hosts can supply typography, spacing and palette defaults through `textStyle` and `resolveColor`.

  Count inline atoms when toggling formatting and inheriting typing marks. Native editors use the same `marksAtOffset` helper as Core.

  Keep the caret in place across pasted CRLF line breaks and collaborative paragraph splits. A replaced document rejects pending saves. The iOS view responds to Dynamic Type and appearance changes, clears removed accessibility labels and placeholders, and hides the local caret and selection from collaborators on detach.

  Breaking: no

- Updated dependencies [32ca84c]
  - @input/pen-core@0.6.1
  - @input/pen-types@0.6.1
