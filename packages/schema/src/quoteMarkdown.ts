/** Prefix every line with `> `, so the lines after a line break stay inside the quote. */
export function quoteMarkdown(text: string): string {
	return (
		text
			.split("\n")
			// SEC5: each line is already-serialized inline markdown.
			.map((line) => `> ${line}`)
			.join("\n")
	);
}
