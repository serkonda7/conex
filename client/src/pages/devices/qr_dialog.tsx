/** QR code of a device's label: its TANSS page by device ID, for printing or scanning. */
import { type JSX, onCleanup, onMount } from 'solid-js'
import { renderSVG } from 'uqr'
import { Modal } from '../../components/modal'
import { t } from '../../i18n'

/** Label: 23 × 23 mm die-cut (Brother QL), the QR code over `#<device ID>`. */
const LABEL_CSS = `
@page { size: 23mm 23mm; margin: 0; }
html, body { margin: 0; padding: 0; }
body {
	width: 23mm; height: 23mm; box-sizing: border-box; padding: 1mm;
	display: flex; flex-direction: column; align-items: center; justify-content: center;
	gap: 0.5mm; overflow: hidden;
	font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff;
}
svg { width: 17mm; height: 17mm; flex: none; display: block; }
.id {
	max-width: 100%; font-size: 7pt; font-weight: bold; line-height: 1;
	white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
`

/** Prints the label from a hidden frame, so only the label reaches the printer. */
function printLabel(svg: string, deviceId: string): void {
	const frame = document.createElement('iframe')
	frame.setAttribute('aria-hidden', 'true')
	frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden'
	document.body.append(frame)
	const win = frame.contentWindow
	const doc = frame.contentDocument
	if (!win || !doc) {
		frame.remove()
		return
	}
	const style = doc.createElement('style')
	style.textContent = LABEL_CSS
	doc.head.append(style)
	// The SVG holds only generated paths; the ID goes in as text.
	doc.body.innerHTML = svg
	const id = doc.createElement('div')
	id.className = 'id'
	id.textContent = `#${deviceId}`
	doc.body.append(id)
	win.addEventListener('afterprint', () => frame.remove(), { once: true })
	win.focus()
	win.print()
}

/** Modal showing the QR code of `url` and the URL itself, with a label print. */
export function DeviceQrDialog(props: {
	deviceId: string
	url: string
	on_close: () => void
}): JSX.Element {
	// The SVG holds only generated paths, no input text, so it is safe as markup.
	const svg = (): string => renderSVG(props.url, { border: 1 })
	// Ctrl/Cmd+P prints the label instead of the page behind the dialog.
	const onKeyDown = (e: KeyboardEvent): void => {
		if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'p') {
			e.preventDefault()
			e.stopPropagation()
			printLabel(svg(), props.deviceId)
		}
	}
	onMount(() => window.addEventListener('keydown', onKeyDown, true))
	onCleanup(() => window.removeEventListener('keydown', onKeyDown, true))
	return (
		<Modal title={t('device.qrTitle', { id: props.deviceId })} on_close={props.on_close}>
			<div class="device-qr">
				<div class="device-qr-code" role="img" aria-label={props.url} innerHTML={svg()} />
				<a href={props.url} target="_blank" rel="noopener noreferrer">
					{props.url}
				</a>
			</div>
			<div class="modal-actions">
				<button
					type="button"
					class="btn-primary"
					onClick={(): void => printLabel(svg(), props.deviceId)}
				>
					{t('device.printLabel')}
				</button>
				<button type="button" onClick={props.on_close}>
					{t('common.close')}
				</button>
			</div>
		</Modal>
	)
}
