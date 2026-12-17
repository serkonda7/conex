/** Draws one block of a document; a new block type needs a case here. */
import type {
	Block,
	ChartBlock,
	ColumnsBlock,
	ContactsBlock,
	CoverBlock,
	FloorplanBlock,
	ImageBlock,
	KeyValuesBlock,
	KpiBlock,
	MarkdownBlock,
	NoticeBlock,
	PanelPortsBlock,
	RackElevationBlock,
	SectionBlock,
	SignaturesBlock,
	TableBlock,
	TocBlock,
} from 'shared/src/documents'
import { type JSX, Match, Switch } from 'solid-js'
import { ChartBlockView } from './chart'
import { ColumnsBlockView } from './columns'
import { ContactsBlockView } from './contacts'
import { CoverBlockView } from './cover'
import { FloorplanBlockView } from './floorplan'
import { ImageBlockView } from './image'
import { KeyValuesBlockView } from './key_values'
import { KpiBlockView } from './kpi'
import { MarkdownBlockView } from './markdown'
import { NoticeBlockView } from './notice'
import { PanelPortsBlockView } from './panel_ports'
import { RackElevationBlockView } from './rack_elevation'
import { SectionBlockView } from './section'
import { SignaturesBlockView } from './signatures'
import { TableBlockView } from './table'
import { TocBlockView } from './toc'

/** `block` as the type `K`, or false (for `Match`). */
function of<K extends Block['type']>(block: Block, type: K): Extract<Block, { type: K }> | false {
	return block.type === type ? (block as Extract<Block, { type: K }>) : false
}

export function BlockView(props: { block: Block }): JSX.Element {
	return (
		<Switch>
			<Match when={of(props.block, 'cover')}>
				{(block: () => CoverBlock) => <CoverBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'toc')}>
				{(block: () => TocBlock) => <TocBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'section')}>
				{(block: () => SectionBlock) => <SectionBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'columns')}>
				{(block: () => ColumnsBlock) => <ColumnsBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'key_values')}>
				{(block: () => KeyValuesBlock) => <KeyValuesBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'table')}>
				{(block: () => TableBlock) => <TableBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'rack_elevation')}>
				{(block: () => RackElevationBlock) => <RackElevationBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'floorplan')}>
				{(block: () => FloorplanBlock) => <FloorplanBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'panel_ports')}>
				{(block: () => PanelPortsBlock) => <PanelPortsBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'notice')}>
				{(block: () => NoticeBlock) => <NoticeBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'markdown')}>
				{(block: () => MarkdownBlock) => <MarkdownBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'contacts')}>
				{(block: () => ContactsBlock) => <ContactsBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'image')}>
				{(block: () => ImageBlock) => <ImageBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'kpi')}>
				{(block: () => KpiBlock) => <KpiBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'signatures')}>
				{(block: () => SignaturesBlock) => <SignaturesBlockView block={block()} />}
			</Match>
			<Match when={of(props.block, 'chart')}>
				{(block: () => ChartBlock) => <ChartBlockView block={block()} />}
			</Match>
		</Switch>
	)
}
