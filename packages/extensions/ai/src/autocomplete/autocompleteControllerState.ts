import type { AutocompleteControllerHost } from "./autocompleteControllerHost";
import {
	freezeProviderDescriptors,
} from "./autocompleteControllerSnapshots";
import type { AutocompleteProviderDescriptor } from "./providers/types";
import type {
	AutocompleteBlockedReason,
	AutocompleteControllerState,
} from "./types";

export function setBlockedReason(
	controller: AutocompleteControllerHost,
	reason: AutocompleteBlockedReason,
): void {
	setState(controller, {
		diagnostics: {
			...controller._state.diagnostics,
			lastBlockedReason: reason,
		},
	});
}

export function clearDebounceTimer(
	controller: AutocompleteControllerHost,
): void {
	if (controller._debounceTimer !== null) {
		clearTimeout(controller._debounceTimer);
		controller._debounceTimer = null;
	}
}

export function setState(
	controller: AutocompleteControllerHost,
	next: Partial<AutocompleteControllerState>,
): void {
	controller._state = {
		...controller._state,
		...next,
	};
	invalidateSnapshot(controller);
	emit(controller);
}

export function getProviderDescriptorsSnapshot(
	controller: AutocompleteControllerHost,
): readonly AutocompleteProviderDescriptor[] {
	if (controller._providerDescriptorsSnapshot === null) {
		controller._providerDescriptorsSnapshot = freezeProviderDescriptors(
			controller._providerRegistry.listProviderDescriptors(),
		);
	}
	return controller._providerDescriptorsSnapshot;
}

export function invalidateSnapshot(
	controller: AutocompleteControllerHost,
): void {
	controller._snapshot = null;
}

export function invalidateProviderDescriptorsSnapshot(
	controller: AutocompleteControllerHost,
): void {
	controller._providerDescriptorsSnapshot = null;
	invalidateSnapshot(controller);
}

export function emit(controller: AutocompleteControllerHost): void {
	for (const listener of controller._listeners) {
		listener();
	}
}
