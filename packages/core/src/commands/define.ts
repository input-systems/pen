import type {
	Command,
	CommandHandler,
	FacetProvider,
	Precedence,
} from "@input/pen-types";

import { commandsFacet } from "../facets/coreFacets";

export const BUILTIN_COMMAND_PRECEDENCE: Precedence = "default";

export interface CommandHandlerProviderRecord extends FacetProvider {
	readonly command: Command<unknown>;
	readonly handler: CommandHandler<unknown>;
}

export function defineCommand<P = void>(name: string): Command<P> {
	return { name };
}

export function commandHandler<P>(
	command: Command<P>,
	handler: CommandHandler<P>,
	precedence: Precedence = BUILTIN_COMMAND_PRECEDENCE,
): FacetProvider {
	const registration = {
		command: command as Command<unknown>,
		handler: handler as CommandHandler<unknown>,
	};
	// Keep the inspectable command/handler pair on the actual facet provider.
	return Object.assign(
		commandsFacet.of(registration, precedence),
		registration,
	);
}

export function isCommandHandlerProvider(
	provider: FacetProvider,
): provider is CommandHandlerProviderRecord {
	return (
		provider.facetName === commandsFacet.name &&
		"command" in provider &&
		"handler" in provider
	);
}
