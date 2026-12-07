# @input/pen

## Purpose

Batteries-included starter for Pen: the default preset plus editor constructors that apply it by default

## Public Role

Package the standard runtime stack for most adopters so they can start from a coherent default with one import and `createEditor()`.

## Key Exports / Entrypoints

- Export map: `.`
- Root exports: `createEditor()` and `createHeadlessEditor()` (core's constructors with an omitted `preset` defaulted to `defaultPreset()`), `defaultPreset()`, `DefaultPresetOptions`, `aiPreset()`, `AiPresetOptions`, and the re-exported types `CreateEditorOptions` and `Editor`
- Workspace scripts: `build`, `clean`, `dev`, `test`, `typecheck`

## Dependencies And Boundaries

- Runtime dependencies: `@input/pen-ai`, `@input/pen-core`, `@input/pen-tools`, `@input/pen-interop`, `@input/pen-schema`, `@input/pen-shortcuts`, `@input/pen-types`, `@input/pen-undo`
- Peer dependencies: No peer dependencies declared.
- Boundary: Presets compose existing runtime packages rather than becoming new architecture layers.

## Data Flow / Runtime Model

`defaultPreset()` is the only batteries-included composition path, and this package's `createEditor()` / `createHeadlessEditor()` apply it whenever the caller passes no `preset` — explicit `preset`, `schema`, and `extensions` options pass through to core unchanged. Core's bare `createEditor()` installs neither this stack nor a schema.

The preset's `resolve()` returns `createDefaultSchema()` plus, unless turned off, `undoExtension()`, `richTextShortcutsExtension()`, and `htmlClipboardExtension()` (`name: "html-clipboard"`), which contributes `{ html: htmlImporter }` through `clipboardFacet` (R8) so HTML paste works without a renderer-owned importer. `aiPreset()` returns the same stack preceded by Pen's agent batteries: `textStreamExtension()` from `@input/pen-core` (always, so `editor.openTextStream` works even with `deltaStream: false`; ST10), `toolsExtension()` and `deltaStreamExtension()` from `@input/pen-ai/stream` (each on unless `tools: false` / `deltaStream: false`), and the opt-in `smoothStreamExtension()` (`smoothStream: true` or a `SmoothStreamOptions` object, ST7–ST9). `defaultPreset()` references no AI module and no text stream, so a bundle that never references `aiPreset` ships none of them, and its `editor.openTextStream` rejects with `text-stream-unavailable` until the host adds `textStreamExtension()`; `DefaultPresetOptions` still accepts `tools: false` and `deltaStream: false` as no-ops. Hosts can turn the defaults off or pass typed options to the composed packages. Hosts that need full control should skip the preset and register extensions explicitly through `createEditor({ extensions: [...] })`.

## Integration Notes

- Path in workspace: `packages/pen`
- Spec path mirrors workspace path: `packages/pen.md`
- This package is part of the current package surface and should stay aligned with the headless runtime architecture.
- This package's `createEditor()` is the standard rich-text stack; pass `preset: defaultPreset({ ... })` to turn members off, or a custom preset to replace the stack. Core's `createEditor()` includes no shortcuts and no stream extension. React and Vue `useEditor()` inject `defaultSchema` only; they still do not call this preset.

## Current Maturity / Intended Usage

Workspace package at version `0.6.0`; intended usage is current-state but still evolving.

## Non-goals

Do not treat presets as a replacement for explicit extension composition when hosts need custom policy.
