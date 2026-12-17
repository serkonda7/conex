/** Device role glyphs Tabler lacks, drawn on its 24px grid and stroke. */
import type { JSX } from 'solid-js'
import type { IconComponent } from './icons'

/** Box with a power bolt over a network jack. */
export const IconPoeInjector: IconComponent = (props: { size?: number }): JSX.Element => (
	<svg
		width={props.size ?? 24}
		height={props.size ?? 24}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<rect x="4" y="3" width="16" height="18" rx="2" />
		<path d="M12.75 5.5l-2.75 4h4l-2.75 4" />
		<path stroke-width="1.5" d="M9 15.75h6v2h-1.5v1.25h-3v-1.25h-1.5z" />
	</svg>
)
