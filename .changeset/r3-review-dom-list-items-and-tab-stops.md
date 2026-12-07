---
"@input/pen-dom": patch
---

Two fixes to the one-element text block. A list item keeps a separate `span[data-pen-inline-content]` under its `role="listitem"` block host, so the editable surface's `role="textbox"` no longer replaces the list-item role (AX1); a text block converted to a list item is rebuilt with that host, keeping focus and the caret when it was being edited, and a list item converted back keeps it. Releasing a one-element block's surface now leaves the block host at `tabindex="-1"` instead of removing the attribute, so a released block keeps the tab-order state every other block host has (AX1).

Breaking: no
