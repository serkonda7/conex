import { POE_MODES, POE_TYPES, SELECTABLE_PASS_THROUGH_PORT_TYPES } from 'shared/src/schemas'

export interface PromptRole {
	name: string
	description: string | null
}

/** Rule and list for `default_device_role`, falling back to a catch-all role like "Sonstige". */
function roleRules(roles: readonly PromptRole[]): string {
	if (roles.length === 0) {
		return '- default_device_role: never emit.'
	}
	const fallback = roles.find((r) => /^sonstig/i.test(r.name.trim()))
	const ifNone = fallback ? `"${fallback.name}"` : 'omit'
	const list = roles.map((r) =>
		r.description ? `  - ${r.name}: ${r.description}` : `  - ${r.name}`,
	)
	return `- default_device_role: exact name from list. None fit: ${ifNone}. Never invent.\n${list.join('\n')}`
}

/** Format and field rules shared by the prompts. */
function outputRules(roles: readonly PromptRole[]): string {
	return `Output: one YAML doc, starts with ---, in fenced yaml block. Outside block: path device-types/<Manufacturer>/<model-slug>.yaml, summary.

Language: German for free text (model, description, comments, summary). Brand names, product designations unchanged. Generic terms German ("Patchfeld 24-Port Cat6", "Fachboden"). Vendor-neutral: manufacturer "Generisch".

Keys allowed: manufacturer, model, u_height, is_full_depth, default_device_role, part_number, spec_url, eol_date, description, comments, interfaces, ports, power-ports, power-outlets, display-ports, rear-ports, front-ports. Drop rest. ports, not console-ports.

Rules:
- manufacturer = path directory name. manufacturer, model: 1-100 chars.
- u_height: int 0-60, 0 for non-rack. is_full_depth: true only full-depth rack devices.
- Port names: unique across lists (front + rear may share), 1-50 chars, ^[A-Za-z0-9ÄÖÜäöüß_.? -]+$, no slashes. No empty strings.
- No generic "Port" prefix: plain numbered port = bare number ("01"). Keep meaningful prefix as printed ("LAN 1", "SFP 1", "eth01", "Management").
- Zero-pad series to width of highest number ("01"-"24", "eth01"-"eth48"). Series <= 9: no pad. One scheme per series, also across types/PoE ("01"-"16" PoE+, "17"-"24" PoE++). List in number order. Rear port named after front ports ("Rear 01").
- interfaces type: NetBox slug, e.g. 1000base-t, 10gbase-t, 1000base-x-sfp, 10gbase-x-sfpp, 25gbase-x-sfp28, 40gbase-x-qsfpp, 100gbase-x-qsfp28, ieee802.11ac, ieee802.11ax, ieee802.11be, lte, 5g, other.
- interfaces PoE: wired only, only if documented. poe_mode ${POE_MODES.join('|')}. poe_type ${POE_TYPES.join(', ')}; needs poe_mode; passive PoE: omit.
- ports type: rj-45, de-9, db-25, rj-11, rj-12, mini-din-8, usb-a, usb-b, usb-c, usb-mini-a, usb-mini-b, usb-micro-a, usb-micro-b, usb-micro-ab, port, other.
- display-ports type required: hdmi, displayport, vga, dvi.
- Patch panel, cassette: rear-ports {name, type, positions} (1 = plain outlet, N = MPO trunk). front-ports {name, type, rear_port, rear_port_position} (default 1). One front port per rear position. NetBox port-mappings: convert to these keys. Types: ${SELECTABLE_PASS_THROUGH_PORT_TYPES.join(', ')}. 110-punch, st, fc, mtrj only if needed.
- power-ports type: NetBox slug (iec-60320-c14, iec-60320-c20, ita-ef, dc-terminal, usb-c) or dc-barrel. maximum_draw: int watts >= 1, only if documented. power-outlets type: iec-60320-c13, iec-60320-c19, ita-f, dc-terminal, usb-a.
- face: front|rear, only if port off default side. Default rear: power-ports, power-outlets, rear-ports. Rest front.
${roleRules(roles)}
- part_number (<= 100 chars), spec_url (manufacturer datasheet URL, <= 200 chars): primary sources only, else omit.
- eol_date: YYYY-MM-DD, end of support of this exact model. Only from official manufacturer notice naming model with day or month (month: first day, say so). Cite source. Else omit. No memory, estimates, third parties, sibling models, end-of-sale dates.
- description: one line, <= 250 chars. comments: short notes that fit nowhere else, no links. No port descriptions; essential info into port name.`
}

const CLOSING = 'After block: sources, hit/miss per library, uncertain fields, path.'

export function buildAiPrompt(
	manufacturer: string,
	model: string,
	roles: readonly PromptRole[],
): string {
	return `Make conex device-type YAML. Manufacturer "${manufacturer}", model "${model}".

Sources, in order:
1. https://github.com/serkonda7/conex-device-types (device-types/<Manufacturer>/<model>.yaml): exact match = use as-is, except language rules.
2. https://github.com/netbox-community/devicetype-library: baseline.
3. Manufacturer datasheets, PSREF, manuals: fill gaps. Never guess. Unsure: omit optional field, or type other (interfaces) / port (ports).

Vendor-neutral (manufacturer "Generic", "generisch", "-"): libraries keep under Generic/, English names. Search English term + synonyms ("Patch Panel 24-Port Cat6"). Ports: usual config of device class. Assumptions = uncertain.

${outputRules(roles)}

${CLOSING}`
}

/**
 * Prompt to refresh an existing type, e.g. after prompt or field changes.
 * Upstream files may predate those changes, so unlike `buildAiPrompt` nothing
 * is returned as-is, and the identity stays fixed so the update can't drift.
 */
export function buildAiUpdatePrompt(currentYaml: string, roles: readonly PromptRole[]): string {
	return `Update conex device-type YAML to rules below.

\`\`\`yaml
${currentYaml.trim()}
\`\`\`

- manufacturer, model: keep unchanged.
- Keep correct values, also hand-edited port names. No reword, no reorder without reason. Rename ports breaking naming rules.
- Check every field, add missing data. Sources: 1. https://github.com/serkonda7/conex-device-types, 2. https://github.com/netbox-community/devicetype-library, 3. manufacturer datasheets, PSREF, manuals. Library files may predate rules: never copy as-is. Manufacturer beats libraries. Libraries never overwrite correct value.
- Return full definition, every port. Missing port = removed. Missing key = kept, so omit unverified. null only to clear wrong value.
- Front-port mappings: never guess.

${outputRules(roles)}

${CLOSING} Also: changes + why.`
}
