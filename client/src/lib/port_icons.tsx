/** Connector drawings shared with the port-types documentation. */
import type { JSX } from 'solid-js'
import urlC5 from '../../../docs/src/img/port-icons/c5.svg?url&no-inline'
import urlC6 from '../../../docs/src/img/port-icons/c6.svg?url&no-inline'
import urlC7 from '../../../docs/src/img/port-icons/c7.svg?url&no-inline'
import urlC8 from '../../../docs/src/img/port-icons/c8.svg?url&no-inline'
import urlC13 from '../../../docs/src/img/port-icons/c13.svg?url&no-inline'
import urlC19 from '../../../docs/src/img/port-icons/c19.svg?url&no-inline'
import urlC20 from '../../../docs/src/img/port-icons/c20.svg?url&no-inline'
import urlDb25 from '../../../docs/src/img/port-icons/db25.svg?url&no-inline'
import urlDcBarrel from '../../../docs/src/img/port-icons/dc-barrel.svg?url&no-inline'
import urlDcTerminal from '../../../docs/src/img/port-icons/dc-terminal.svg?url&no-inline'
import urlDe9 from '../../../docs/src/img/port-icons/de9.svg?url&no-inline'
import urlDisplayport from '../../../docs/src/img/port-icons/displayport.svg?url&no-inline'
import urlDvi from '../../../docs/src/img/port-icons/dvi.svg?url&no-inline'
import urlFiber from '../../../docs/src/img/port-icons/fiber.svg?url&no-inline'
import urlHdmi from '../../../docs/src/img/port-icons/hdmi.svg?url&no-inline'
import urlLc from '../../../docs/src/img/port-icons/lc.svg?url&no-inline'
import urlMiniDin8 from '../../../docs/src/img/port-icons/mini-din8.svg?url&no-inline'
import urlMpo from '../../../docs/src/img/port-icons/mpo.svg?url&no-inline'
import urlPowerInlet from '../../../docs/src/img/port-icons/power-inlet.svg?url&no-inline'
import urlRj11 from '../../../docs/src/img/port-icons/rj11.svg?url&no-inline'
import urlRj12 from '../../../docs/src/img/port-icons/rj12.svg?url&no-inline'
import urlRj45 from '../../../docs/src/img/port-icons/rj45.svg?url&no-inline'
import urlSc from '../../../docs/src/img/port-icons/sc.svg?url&no-inline'
import urlSchuko from '../../../docs/src/img/port-icons/schuko.svg?url&no-inline'
import urlSt from '../../../docs/src/img/port-icons/st.svg?url&no-inline'
import urlUsbA from '../../../docs/src/img/port-icons/usb-a.svg?url&no-inline'
import urlUsbB from '../../../docs/src/img/port-icons/usb-b.svg?url&no-inline'
import urlUsbC from '../../../docs/src/img/port-icons/usb-c.svg?url&no-inline'
import urlUsbMicroA from '../../../docs/src/img/port-icons/usb-micro-a.svg?url&no-inline'
import urlUsbMicroB from '../../../docs/src/img/port-icons/usb-micro-b.svg?url&no-inline'
import urlUsbMiniA from '../../../docs/src/img/port-icons/usb-mini-a.svg?url&no-inline'
import urlUsbMiniB from '../../../docs/src/img/port-icons/usb-mini-b.svg?url&no-inline'
import urlVga from '../../../docs/src/img/port-icons/vga.svg?url&no-inline'
import type { IconComponent } from './icons'

/** Draw the symbol of a drawing file, the same file the documentation shows. */
function portIcon(url: string): IconComponent {
	return (props: { size?: number }): JSX.Element => (
		<svg
			width={props.size ?? 24}
			height={props.size ?? 24}
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			<use href={`${url}#icon`} />
		</svg>
	)
}

export const IconRj45: IconComponent = portIcon(urlRj45)
export const IconFiber: IconComponent = portIcon(urlFiber)
export const IconUsbA: IconComponent = portIcon(urlUsbA)
export const IconUsbB: IconComponent = portIcon(urlUsbB)
export const IconUsbC: IconComponent = portIcon(urlUsbC)
export const IconUsbMiniA: IconComponent = portIcon(urlUsbMiniA)
export const IconUsbMiniB: IconComponent = portIcon(urlUsbMiniB)
export const IconUsbMicroA: IconComponent = portIcon(urlUsbMicroA)
export const IconUsbMicroB: IconComponent = portIcon(urlUsbMicroB)
export const IconDe9: IconComponent = portIcon(urlDe9)
export const IconDb25: IconComponent = portIcon(urlDb25)
export const IconRj11: IconComponent = portIcon(urlRj11)
export const IconRj12: IconComponent = portIcon(urlRj12)
export const IconMiniDin8: IconComponent = portIcon(urlMiniDin8)
export const IconPowerInlet: IconComponent = portIcon(urlPowerInlet)
export const IconSchuko: IconComponent = portIcon(urlSchuko)
export const IconHdmi: IconComponent = portIcon(urlHdmi)
export const IconDisplayPort: IconComponent = portIcon(urlDisplayport)
export const IconVga: IconComponent = portIcon(urlVga)
export const IconDvi: IconComponent = portIcon(urlDvi)
export const IconC13: IconComponent = portIcon(urlC13)
export const IconC20: IconComponent = portIcon(urlC20)
export const IconC19: IconComponent = portIcon(urlC19)
export const IconC8: IconComponent = portIcon(urlC8)
export const IconC7: IconComponent = portIcon(urlC7)
export const IconC6: IconComponent = portIcon(urlC6)
export const IconC5: IconComponent = portIcon(urlC5)
export const IconDcTerminal: IconComponent = portIcon(urlDcTerminal)
export const IconDcBarrel: IconComponent = portIcon(urlDcBarrel)
export const IconLc: IconComponent = portIcon(urlLc)
export const IconSc: IconComponent = portIcon(urlSc)
export const IconSt: IconComponent = portIcon(urlSt)
export const IconMpo: IconComponent = portIcon(urlMpo)
