import type {
	ApplyOptions,
	Command,
	CommandHandlerRegistration,
	CommandResult,
	DiagnosticEvent,
	DocumentOp,
	DocumentState,
	Editor,
	Facet,
	FacetProvider,
	OpOrigin,
	SelectionState,
	StructuredOpOrigin,
} from "@input/pen-types";

import { isUndoManager, probeUndoManager } from "../editor/undoManager";
import { undoManagerFacet } from "../facets/controllerFacets";
import { commandsFacet, type CommandHandlerTable } from "../facets/coreFacets";
import { defineFacet } from "../facets/defineFacet";
import { createFacetRegistry } from "../facets/registry";

export interface CommandDispatchContext {
	origin?: OpOrigin;
	fromKeymap?: boolean;
}

export interface RecordedApplyIntent {
	ops: DocumentOp[];
	options?: ApplyOptions;
}

export interface RecordedSelectionIntent {
	selection: SelectionState;
	origin: "keyboard" | "programmatic";
}

export interface CreateCommandRegistryOptions {
	providers?: readonly FacetProvider[];
	editor?: Editor;
	apply?: (ops: DocumentOp[], options?: ApplyOptions) => void;
	setSelection?: (
		selection: SelectionState,
		origin: "keyboard" | "programmatic",
	) => void;
}

export interface CommandRegistry {
	dispatch<P>(
		command: Command<P>,
		param: P,
		context?: CommandDispatchContext,
	): boolean;
	canDispatch<P>(command: Command<P>, param: P): boolean;
	probe(): Editor;
	readonly recordedApplies: readonly RecordedApplyIntent[];
	readonly recordedSelections: readonly RecordedSelectionIntent[];
	readonly diagnostics: readonly DiagnosticEvent[];
}

// The editor and a separately bundled renderer can load different copies
// of core. Facets are keyed by name, so they still share one dispatch queue.
export const commandRegistryFacet = /* @__PURE__ */ defineFacet<
	CommandRegistry,
	CommandRegistry | undefined
>({
	name: "pen.commandRegistry",
	static: true,
	combine: (inputs) => inputs[0],
});

const SELECTION_WRITE_KEYS = new Set<PropertyKey>([
	"selectBlock",
	"selectBlocks",
	"selectCell",
	"selectCellRange",
	"selectText",
	"selectTextRange",
	"selectAll",
	"replaceSelection",
	"deleteSelection",
]);

type SelectionWriteOrigin = "keyboard" | "programmatic";

type InterpretedResult =
	| { kind: "miss" }
	| { kind: "handled" }
	| { kind: "ops"; ops: DocumentOp[]; options?: ApplyOptions }
	| { kind: "selection"; selection: SelectionState };

interface QueuedDispatch {
	command: Command<unknown>;
	param: unknown;
	context?: CommandDispatchContext;
}

export function createCommandRegistry(
	options: CreateCommandRegistryOptions = {},
): CommandRegistry {
	const sourceEditor = options.editor ?? createMinimalEditor();
	const readHandlers = commandTable(sourceEditor, options.providers);
	const recordedApplies: RecordedApplyIntent[] = [];
	const recordedSelections: RecordedSelectionIntent[] = [];
	const diagnostics: DiagnosticEvent[] = [];
	const queue: QueuedDispatch[] = [];
	let dispatching = false;

	function emitDiagnostic(event: DiagnosticEvent): void {
		diagnostics.push(event);
		sourceEditor.internals?.emit("diagnostic", event);
	}

	function commitApply(
		ops: DocumentOp[],
		applyOptions: ApplyOptions | undefined,
	): void {
		recordedApplies.push({ ops, options: applyOptions });
		options.apply?.(ops, applyOptions);
	}

	function commitSelection(
		selection: SelectionState,
		origin: SelectionWriteOrigin,
	): void {
		recordedSelections.push({ selection, origin });
		options.setSelection?.(selection, origin);
	}

	function invoke(
		entry: CommandHandlerRegistration,
		editor: Editor,
		param: unknown,
	): InterpretedResult {
		try {
			return interpretCommandResult(entry.handler(editor, param));
		} catch (error) {
			emitDiagnostic({
				code: "PEN_EXT_008",
				level: "error",
				source: "extension",
				message: `Command handler "${entry.command.name}" threw`,
				remediation:
					"Check the command handler for errors during dispatch and capability checks.",
				command: entry.command.name,
				error,
			});
			return { kind: "miss" };
		}
	}

	function runDispatch(
		command: Command<unknown>,
		param: unknown,
		context: CommandDispatchContext | undefined,
	): boolean {
		for (const entry of readHandlers()[command.name] ?? []) {
			let appliedDuringHandler = false;
			let selectedDuringHandler = false;
			const dispatchEditor = wrapEditor(sourceEditor, {
				onApply(ops, applyOptions) {
					appliedDuringHandler = true;
					commitApply(
						ops,
						stampDispatchOrigin(
							command.name,
							applyOptions,
							context?.origin,
							emitDiagnostic,
						),
					);
				},
				onSetSelection(selection) {
					selectedDuringHandler = true;
					commitSelection(
						selection,
						context?.fromKeymap ? "keyboard" : "programmatic",
					);
				},
			});
			const interpreted = invoke(entry, dispatchEditor, param);
			switch (interpreted.kind) {
				case "miss":
					if (appliedDuringHandler || selectedDuringHandler)
						return true;
					continue;
				case "handled":
					return true;
				case "ops": {
					if (appliedDuringHandler) {
						emitDiagnostic({
							code: "command-double-effect",
							level: "warn",
							source: "commands",
							message:
								"handler applied during dispatch and returned ops",
							command: command.name,
						});
						return true;
					}
					commitApply(
						interpreted.ops,
						stampDispatchOrigin(
							command.name,
							{
								origin: context?.origin ?? "user",
								...interpreted.options,
							},
							context?.origin,
							emitDiagnostic,
						),
					);
					return true;
				}
				case "selection":
					commitSelection(
						interpreted.selection,
						context?.fromKeymap ? "keyboard" : "programmatic",
					);
					return true;
				default: {
					const _exhaustive: never = interpreted;
					return _exhaustive;
				}
			}
		}
		return false;
	}

	function dispatch<P>(
		command: Command<P>,
		param: P,
		context?: CommandDispatchContext,
	): boolean {
		if (dispatching) {
			queue.push({
				command: command as Command<unknown>,
				param,
				context,
			});
			return true;
		}

		dispatching = true;
		try {
			const handled = runDispatch(
				command as Command<unknown>,
				param,
				context,
			);
			while (queue.length > 0) {
				const queued = queue.shift();
				if (!queued) {
					break;
				}
				runDispatch(queued.command, queued.param, queued.context);
			}
			return handled;
		} finally {
			dispatching = false;
		}
	}

	function canDispatch<P>(command: Command<P>, param: P): boolean {
		const probeEditor = wrapEditor(sourceEditor);
		for (const entry of readHandlers()[command.name] ?? []) {
			if (invoke(entry, probeEditor, param).kind !== "miss") {
				return true;
			}
		}
		return false;
	}

	return {
		dispatch,
		canDispatch,
		probe: () => wrapEditor(sourceEditor),
		recordedApplies,
		recordedSelections,
		diagnostics,
	};
}

/** D1: live editors see settled computed handlers. Standalone registries
 * resolve their explicit providers with the same R1 ordering and combine. */
function commandTable(
	editor: Editor,
	providers?: readonly FacetProvider[],
): () => CommandHandlerTable {
	if (!providers && editor.facet) {
		return () => editor.facet(commandsFacet);
	}
	const facets = createFacetRegistry({
		editor,
		providers: providers?.filter((p) => p.facetName === commandsFacet.name),
	});
	facets.markReady();
	return () => facets.read(commandsFacet);
}

function asStructuredOrigin(origin: OpOrigin): StructuredOpOrigin {
	return typeof origin === "string" ? { type: origin } : { ...origin };
}

function stampDispatchOrigin(
	commandName: string,
	applyOptions: ApplyOptions | undefined,
	contextOrigin: OpOrigin | undefined,
	emitDiagnostic: (event: DiagnosticEvent) => void,
): ApplyOptions {
	const incoming = applyOptions?.origin ?? contextOrigin ?? "user";
	const structured = asStructuredOrigin(incoming);
	const overwriteAttempted =
		structured.intent !== undefined && structured.intent !== commandName;
	if (overwriteAttempted) {
		emitDiagnostic({
			code: "command-intent-overwrite",
			level: "warn",
			source: "commands",
			message:
				"handler or host origin.intent was ignored; dispatch stamps the command name",
			command: commandName,
			attempted: structured.intent,
		});
	}
	return {
		...applyOptions,
		origin: {
			...structured,
			intent: commandName,
		},
	};
}

function interpretCommandResult(
	result: CommandResult | false,
): InterpretedResult {
	if (result === false) {
		return { kind: "miss" };
	}
	if (result === true) {
		return { kind: "handled" };
	}
	if ("ops" in result) {
		return { kind: "ops", ops: result.ops, options: result.options };
	}
	if ("selection" in result) {
		return { kind: "selection", selection: result.selection };
	}
	const _exhaustive: never = result;
	return _exhaustive;
}

function ignoreWrite(): void {}

function wrapEditor(
	source: Editor,
	hooks?: {
		onApply: (ops: DocumentOp[], options?: ApplyOptions) => void;
		onSetSelection: (selection: SelectionState) => void;
	},
): Editor {
	function readProbeFacet(facet: Facet<unknown, unknown>) {
		if (facet.name === commandRegistryFacet.name) return undefined;
		const value = source.facet(facet);
		return facet.name === undoManagerFacet.name && isUndoManager(value)
			? probeUndoManager(value)
			: value;
	}
	const writes = hooks ?? {
		onApply: ignoreWrite,
		onSetSelection: ignoreWrite,
	};
	return new Proxy(source, {
		get(target, prop, receiver) {
			if (prop === "apply") return writes.onApply;
			if (prop === "setSelection") return writes.onSetSelection;
			const helper = SELECTION_WRITE_KEYS.has(prop);
			if (!hooks) {
				if (prop === "undoManager")
					return probeUndoManager(target.undoManager);
				if (prop === "facet") return readProbeFacet;
				if (helper) return ignoreWrite;
			}
			const value = Reflect.get(target, prop, receiver);
			if (typeof value === "function") {
				// Selection helpers call apply and setSelection on their receiver.
				// Keep those calls inside the dispatch origin and effect checks.
				return value.bind(helper ? receiver : target);
			}
			return value;
		},
	});
}

function createMinimalEditor(): Editor {
	const selection: SelectionState = { type: "block", blockIds: [] };
	const documentState = { generation: 0 } as DocumentState;
	return {
		apply() {},
		setSelection() {},
		getSelection() {
			return selection;
		},
		selection,
		documentState,
	} as unknown as Editor;
}
