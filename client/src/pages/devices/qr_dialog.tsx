/** QR code of a device's label: its conex page by device ID, for printing or scanning. */

import { formatDeviceId } from 'shared/src/schemas'
import { type JSX, onCleanup, onMount } from 'solid-js'
import { renderSVG } from 'uqr'
import { Modal } from '../../components/modal'
import { t } from '../../i18n'

/** Label: 23 × 23 mm die-cut (Brother QL), the QR code over `#123 456`. */
const LABEL_CSS = `
@page { size: 23mm 23mm; margin: 0; }
html, body { margin: 0; padding: 0; }
body {
	width: 23mm; height: 23mm; box-sizing: border-box;
	/* The printer prints lower than the page: keep the bottom clear. */
	padding: 2mm 2mm 3mm;
	display: flex; flex-direction: column; align-items: center; justify-content: center;
	gap: 0.4mm; overflow: hidden;
	font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff;
}
svg { width: 14mm; height: 14mm; flex: none; display: block; }
.id {
	max-width: 100%; font-size: 8pt; font-weight: bold; line-height: 1;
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
	id.textContent = `#${formatDeviceId(deviceId)}`
	doc.body.append(id)
	win.addEventListener('afterprint', () => frame.remove(), { once: true })
	win.focus()
	win.print()
}

/** Short link a device's label opens: `/d/<device ID>` resolves to the device page. */
export function deviceLabelUrl(deviceId: string): string {
	return `${window.location.origin}/d/${deviceId}`
}

/** Modal showing the QR code of the device's label link and the link itself, with a label print. */
export function DeviceQrDialog(props: { deviceId: string; on_close: () => void }): JSX.Element {
	const url = (): string => deviceLabelUrl(props.deviceId)
	// The SVG holds only generated paths, no input text, so it is safe as markup.
	const svg = (): string => renderSVG(url(), { border: 1 })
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
		<Modal
			title={t('device.qrTitle', { id: formatDeviceId(props.deviceId) })}
			on_close={props.on_close}
		>
			<div class="device-qr">
				<div class="device-qr-code" role="img" aria-label={url()} innerHTML={svg()} />
				<a href={url()} target="_blank" rel="noopener noreferrer">
					{url()}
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
