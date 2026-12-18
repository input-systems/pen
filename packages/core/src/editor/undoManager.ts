import type { UndoManager } from "@input/pen-types";

/** Inert undo manager used when @input/pen-undo is not installed. */
export const NOOP_UNDO: UndoManager = {
	undo: () => false,
	redo: () => false,
	canUndo: () => false,
	canRedo: () => false,
	stopCapturing: () => {},
	withCapture: (_origin, _groupId, run) => run(),
	setGroupTimeout: () => {},
	registerTrackedOrigins: () => () => {},
	onStackChange: () => () => {},
};

export function isUndoManager(value: unknown): value is UndoManager {
	if (!value || typeof value !== "object") {
		return false;
	}
	const manager = value as Partial<UndoManager>;
	return (
		typeof manager.undo === "function" &&
		typeof manager.redo === "function" &&
		typeof manager.canUndo === "function" &&
		typeof manager.canRedo === "function"
	);
}

/** D4 exposes availability while keeping the live stacks and capture groups unchanged. */
export function probeUndoManager(manager: UndoManager): UndoManager {
	const canUndo = () => manager.canUndo();
	const canRedo = () => manager.canRedo();
	return { ...NOOP_UNDO, canUndo, canRedo, undo: canUndo, redo: canRedo };
}
