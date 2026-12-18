import type {
	Editor,
	FacetDependency,
	FacetSpec,
	Precedence,
} from "@input/pen-types";

import type { FacetProviderRecord } from "./defineFacet";

export interface OrderedFacetProvider {
	record: FacetProviderRecord;
	input: unknown;
	hasInput: boolean;
	dirty?: boolean;
	extensionOrder: number;
	extension?: string;
	arrayIndex: number;
	precedence: Precedence;
}

export interface FacetSlot {
	spec: FacetSpec<unknown, unknown>;
	providers: OrderedFacetProvider[];
	output: unknown;
	hasOutput: boolean;
}

export interface FacetComputeState {
	editor: Editor | undefined;
	slots: Map<string, FacetSlot>;
	computedOrder: string[];
	dependents: Map<string, string[]>;
	lastCommitId: number | undefined;
	lastSelectionVersion: number | undefined;
}

export interface FacetSettleInput {
	readonly commitId?: number;
	readonly emptyCommit?: boolean;
	readonly documentReplaced?: boolean;
	readonly selectionVersion?: number;
}

export function facetDepName(dep: FacetDependency): string | null {
	if (dep === "document" || dep === "selection") return null;
	return dep.name;
}

export function resolveAllFacets(state: FacetComputeState): void {
	for (const [name, slot] of state.slots) {
		if (slot.spec.static || !state.computedOrder.includes(name)) {
			resolveSlot(state, slot);
		}
	}
	for (const name of state.computedOrder) {
		const slot = state.slots.get(name);
		if (slot) resolveSlot(state, slot);
	}
}

/** Pipeline phase 7 (settle facets): recompute computed providers per R3. */
export function settleFacets(
	state: FacetComputeState,
	input: FacetSettleInput,
): void {
	const documentChanged =
		input.documentReplaced === true ||
		(input.commitId !== undefined &&
			input.commitId !== state.lastCommitId &&
			input.emptyCommit !== true);
	const selectionChanged =
		input.selectionVersion !== undefined &&
		input.selectionVersion !== state.lastSelectionVersion;

	if (input.commitId !== undefined) state.lastCommitId = input.commitId;
	if (input.selectionVersion !== undefined) {
		state.lastSelectionVersion = input.selectionVersion;
	}

	if (!documentChanged && !selectionChanged) return;

	const changedFacets = new Set<string>();
	for (const name of state.computedOrder) {
		const slot = state.slots.get(name);
		if (!slot) continue;
		const outputChanged = settleSlot(
			state,
			slot,
			documentChanged,
			selectionChanged,
			changedFacets,
		);
		if (outputChanged) changedFacets.add(name);
	}
}

function resolveSlot(state: FacetComputeState, slot: FacetSlot): void {
	for (const provider of slot.providers) {
		provider.input = readProviderInput(state, provider);
		provider.hasInput = true;
	}
	slot.output = slot.spec.combine(collectInputs(slot));
	slot.hasOutput = true;
}

function settleSlot(
	state: FacetComputeState,
	slot: FacetSlot,
	documentChanged: boolean,
	selectionChanged: boolean,
	changedFacets: Set<string>,
): boolean {
	const compareInput = slot.spec.compareInput ?? Object.is;
	let inputs: unknown[] | undefined;
	let failed = false;

	// Publish inputs together with their output. A failed calculation leaves
	// its providers dirty even if an upstream facet won't change again.
	for (let index = 0; index < slot.providers.length; index++) {
		const provider = slot.providers[index];
		if (
			!providerNeedsRecompute(
				provider,
				documentChanged,
				selectionChanged,
				changedFacets,
			)
		) {
			continue;
		}
		provider.dirty = true;
		let next: unknown;
		try {
			next = readProviderInput(state, provider);
			if (provider.hasInput && compareInput(provider.input, next)) {
				provider.dirty = false;
				continue;
			}
		} catch (error) {
			failed = true;
			reportFacetError(state, slot, error, provider);
			continue;
		}
		inputs ??= collectInputs(slot);
		inputs[index] = next;
	}

	if (failed || !inputs) return false;
	return publishSlot(state, slot, inputs);
}

function publishSlot(
	state: FacetComputeState,
	slot: FacetSlot,
	inputs: unknown[],
): boolean {
	const compareOutput = slot.spec.compareOutput ?? Object.is;
	let nextOutput: unknown;
	let changed: boolean;
	try {
		nextOutput = slot.spec.combine(inputs);
		changed = !slot.hasOutput || !compareOutput(slot.output, nextOutput);
	} catch (error) {
		reportFacetError(state, slot, error);
		return false;
	}
	for (let index = 0; index < slot.providers.length; index++) {
		const provider = slot.providers[index];
		if (!provider.dirty) continue;
		provider.input = inputs[index];
		provider.dirty = false;
	}
	if (!changed) return false;
	slot.output = nextOutput;
	slot.hasOutput = true;
	return true;
}

function reportFacetError(
	state: FacetComputeState,
	slot: FacetSlot,
	error: unknown,
	provider?: OrderedFacetProvider,
): void {
	state.editor?.internals?.emit("diagnostic", {
		code: "PEN_EXT_007",
		level: "error",
		source: "extension",
		message: `Facet "${slot.spec.name}" failed to recompute`,
		remediation:
			"Check the facet's compute, combine and comparison callbacks.",
		facet: slot.spec.name,
		...(provider && {
			extension: provider.extension,
			providerIndex: provider.arrayIndex,
		}),
		error,
	});
}

function providerNeedsRecompute(
	provider: OrderedFacetProvider,
	documentChanged: boolean,
	selectionChanged: boolean,
	changedFacets: Set<string>,
): boolean {
	if (provider.dirty) return true;
	if (provider.record.kind !== "computed") return false;
	return provider.record.deps.some((dep) => {
		if (dep === "document") return documentChanged;
		if (dep === "selection") return selectionChanged;
		return changedFacets.has(dep.name);
	});
}

function readProviderInput(
	state: FacetComputeState,
	provider: OrderedFacetProvider,
): unknown {
	const record = provider.record;
	switch (record.kind) {
		case "computed":
			return record.compute(state.editor as Editor);
		case "value":
			return record.value;
		default: {
			const _exhaustive: never = record;
			return _exhaustive;
		}
	}
}

function collectInputs(slot: FacetSlot): unknown[] {
	return slot.providers.map((provider) => provider.input);
}
