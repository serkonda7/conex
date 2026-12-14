declare module '*?url&no-inline' {
	const url: string
	export default url
}
declare module '*?inline' {
	const css: string
	export default css
}
declare module 'pagedjs' {
	/** Base of layout hooks; methods named like a hook are registered. */
	export class Handler {
		constructor(chunker: unknown, polisher: unknown, caller: unknown)
		chunker: { source: ParentNode }
	}
	export function registerHandlers(...handlers: (typeof Handler)[]): void
	export class Previewer {
		preview(
			content: DocumentFragment,
			stylesheets: Record<string, string>[],
			renderTo: HTMLElement,
		): Promise<unknown>
		polisher: { destroy(): void }
		chunker: { destroy(): void }
	}
}
