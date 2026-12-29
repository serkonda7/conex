/** Whether the pointer is still inside `el` (drag leave also bubbles from children). */
export function drag_inside(e: DragEvent, el: HTMLElement): boolean {
	// Browsers often leave `relatedTarget` empty on drag events.
	const rect = el.getBoundingClientRect()
	return (
		e.clientX > rect.left &&
		e.clientX < rect.right &&
		e.clientY > rect.top &&
		e.clientY < rect.bottom
	)
}
