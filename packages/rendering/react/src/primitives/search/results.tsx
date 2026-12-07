import React from "react";
import { resolveUiMessage } from "@input/pen-dom";
import { renderAsChild, type AsChildProps } from "../../utils/asChild";
import { useSearchContext } from "./root";

type SearchResultsRenderProps = {
	count: number;
	active: number;
};

export interface SearchResultsProps
	extends
		Omit<React.HTMLAttributes<HTMLDivElement>, "children">,
		Omit<AsChildProps, "children"> {
	children?:
		| React.ReactNode
		| ((state: SearchResultsRenderProps) => React.ReactNode);
	ref?: React.Ref<HTMLElement>;
}

export function SearchResults(props: SearchResultsProps) {
	const { children, ...rest } = props;
	const { state, editor } = useSearchContext();

	const count = state.matches.length;
	const active = count === 0 ? 0 : state.activeIndex + 1;

	let content: React.ReactNode;
	if (typeof children === "function") {
		content = children({ count, active });
	} else if (children != null) {
		content = children;
	} else if (count === 0) {
		content = resolveUiMessage(editor, "pen.search.results.none");
	} else {
		content = resolveUiMessage(editor, "pen.search.results.count", {
			current: active,
			count,
		});
	}

	const primitiveProps: Record<string, unknown> = {
		"data-pen-search-results": "",
		"data-count": count,
		"data-active-index": state.activeIndex,
		"aria-label": resolveUiMessage(editor, "pen.search.results.label"),
	};

	return renderAsChild({ ...rest, children: content }, "div", primitiveProps);
}
