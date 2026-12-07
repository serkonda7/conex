import {
	DEVICE_TYPE_DESCRIPTION_MAX_LENGTH,
	DISPLAY_PORT_KINDS,
	GENERAL_PORT_KINDS,
	NETBOX_INTERFACE_TYPES,
	PASS_THROUGH_PORT_TYPES,
	POE_MODES,
	POE_TYPES,
	POWER_INPUT_KINDS,
	POWER_OUTLET_KINDS,
	SELECTABLE_PASS_THROUGH_PORT_TYPES,
} from './schemas'

export interface PromptRole {
	name: string
}

/** Manufacturer names standing for "no particular vendor". */
const VENDOR_NEUTRAL = /^(generic|generisch|-)$/i

// YAML names power connectors without the class prefix of the stored kind.
const POWER_INPUT_TYPES = POWER_INPUT_KINDS.map((kind) => kind.replace('power-', ''))
const POWER_OUTLET_TYPES = POWER_OUTLET_KINDS.map((kind) => kind.replace('power-outlet-', ''))
const LEGACY_PASS_THROUGH_TYPES = Object.keys(PASS_THROUGH_PORT_TYPES).filter(
	(type) => !(SELECTABLE_PASS_THROUGH_PORT_TYPES as readonly string[]).includes(type),
)

/** Rule for `default_device_role`, falling back to a catch-all role like "Sonstige". */
function roleRule(roles: readonly PromptRole[]): string {
	if (roles.length === 0) {
		return '- default_device_role: never emit.'
	}
	const fallback = roles.find((r) => /^sonstig/i.test(r.name.trim()))
	const ifNone = fallback ? `"${fallback.name}"` : 'omit'
	const names = roles.map((r) => r.name).join(', ')
	return `- default_device_role: exact name of: ${names}. None fit: ${ifNone}. Never invent.`
}

/** Format and field rules shared by the prompts. */
function outputRules(roles: readonly PromptRole[], freeText: string): string {
	return `Output: one YAML doc in fenced yaml block.

Language: German for free text (${freeText}). Brand names, product designations unchanged. Generic terms German ("Patchfeld 24-Port Cat6", "Fachboden").

Keys allowed: manufacturer, model, u_height, is_full_depth, default_device_role, part_number, spec_url, eol_date, description, comments, interfaces, ports, power-ports, power-outlets, display-ports, rear-ports, front-ports. Drop rest.

Rules:
- Never guess. Unsure: omit optional field. Type unknown or unlisted: other (interfaces, ports), omit (power-ports, power-outlets).
- u_height: int 0-60, 0 for non-rack. is_full_depth: true only full-depth rack devices.
- Port names: unique across lists (front + rear may share), ^[A-Za-z0-9ÄÖÜäöüß_.? -]+$. Always quote.
- No generic "Port" prefix: plain numbered port = bare number ("01"). Keep meaningful prefix as printed ("LAN 1", "SFP 1", "eth01", "Management").
- Zero-pad series to width of highest number ("01"-"24", "eth01"-"eth48"). Series <= 9: no pad. One scheme per series, also across types/PoE ("01"-"16" PoE+, "17"-"24" PoE++). List in number order. Rear port named after front ports ("Rear 01").
- Numbered series: one entry per run of equal attributes, name as NetBox range ("[01-24]", "eth[01-48]", start number sets padding). Except front-ports: no ranges, list each port.
- interfaces type: ${Object.keys(NETBOX_INTERFACE_TYPES).join(', ')}.
- interfaces PoE: wired only, only if documented. poe_mode ${POE_MODES.join('|')}. poe_type ${POE_TYPES.join(', ')}; needs poe_mode.
- ports type: ${[...GENERAL_PORT_KINDS, 'other'].join(', ')}.
- display-ports type required: ${DISPLAY_PORT_KINDS.join(', ')}.
- Patch panel, cassette: rear-ports {name, type, positions} (1 = plain outlet, N = MPO trunk). front-ports {name, type, rear_port, rear_port_position} (default 1). One front port per rear position. Types: ${SELECTABLE_PASS_THROUGH_PORT_TYPES.join(', ')}. ${LEGACY_PASS_THROUGH_TYPES.join(', ')} only if needed.
- power-ports type: ${POWER_INPUT_TYPES.join(', ')}. maximum_draw: int watts >= 1, only if documented. power-outlets type: ${POWER_OUTLET_TYPES.join(', ')}.
${roleRule(roles)}
- part_number: manufacturer order code / SKU as on manufacturer site, store or datasheet. Set even if equal or close to model ("UK-Ultra"). Primary sources only, else omit.
- spec_url: manufacturer datasheet or spec page URL of this exact model, <= 200 chars. Primary sources only. Only a URL you opened and that shows the model: no 404, no redirect to home/search/other model, no guessed or rebuilt paths. Else omit.
- eol_date: YYYY-MM-DD, end of support of this exact model. Only from official manufacturer notice naming model with day or month (month: first day, say so). Else omit. No memory, estimates, third parties, sibling models, end-of-sale dates.
- description: one line, <= ${DEVICE_TYPE_DESCRIPTION_MAX_LENGTH} chars. No port descriptions; essential info into port name.
- comments: default omit. Only caveats affecting planning or operation (license needed, special power, known limits). Never mounting, accessories, scope of delivery, IP rating, dimensions, plain specs, repeat of description. No links.`
}

const CLOSING = 'After block, short summary: uncertain fields, source of eol_date if set.'

export function buildAiPrompt(
	manufacturer: string,
	model: string,
	roles: readonly PromptRole[],
): string {
	const vendorNeutral = VENDOR_NEUTRAL.test(manufacturer.trim())
		? `Vendor-neutral device: search English term + synonyms ("Patch Panel 24-Port Cat6"). Ports without source: usual config of device class, list as uncertain.

`
		: ''
	return `Make conex device-type YAML. Manufacturer "${manufacturer}", model "${model}".
manufacturer: exactly "${manufacturer}", even if sources differ.

Sources: web search only. Prefer manufacturer datasheets, PSREF, manuals; other sites only to fill gaps.

${vendorNeutral}${outputRules(roles, 'model, description, comments, summary')}

${CLOSING}`
}

const WEB_SOURCES =
	'Check every field, add missing data. Open existing spec_url: dead, redirected or wrong model = invalid; replace with working URL, else null. Keys absent from YAML too: look up part_number, spec_url, eol_date, ports. Sources: web search only. Prefer manufacturer datasheets, PSREF, manuals. Manufacturer beats other sites. Other sites never overwrite correct value.'

const NO_WEB_SOURCES =
	'Check every field. No web access: add or change only what is certain. Never add part_number, spec_url or eol_date from memory.'

export interface UpdatePromptOptions {
	/** False when the model cannot search the web. */
	research?: boolean
	/** False drops the request for a summary after the YAML block. */
	summary?: boolean
}

/**
 * Prompt to refresh an existing type, e.g. after prompt or field changes.
 * The identity stays fixed so the update can't drift.
 */
export function buildAiUpdatePrompt(
	currentYaml: string,
	roles: readonly PromptRole[],
	{ research = true, summary = true }: UpdatePromptOptions = {},
): string {
	const freeText = summary ? 'description, comments, summary' : 'description, comments'
	const closing = summary ? `\n\n${CLOSING} Also: changes + why.` : ''
	return `Update conex device-type YAML to rules below.

\`\`\`yaml
${currentYaml.trim()}
\`\`\`

- manufacturer, model: keep unchanged.
- Keep correct values, also hand-edited port names. No reword, no reorder without reason. Rename ports breaking naming rules.
- ${research ? WEB_SOURCES : NO_WEB_SOURCES}
- Return full definition, every port: unlisted port = removed. Omitted key = kept, so omit unverified. Except description, comments: omitted = cleared, so repeat to keep if rules allow. null only to clear wrong value.

${outputRules(roles, freeText)}${closing}`
}
