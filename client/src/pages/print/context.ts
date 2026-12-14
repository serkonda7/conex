/** What blocks need of the document around them: header logos and contents entries. */
import type { Block, DocumentModel, DocumentText, SectionBlock } from 'shared/src/documents'
import { createContext, useContext } from 'solid-js'

export interface TocEntry {
	id: string
	level: 1 | 2 | 3
	heading: DocumentText
}

export interface DocumentContextValue {
	header: DocumentModel['header']
	toc: TocEntry[]
	/** Anchor of each section listed in the contents. */
	anchors: Map<SectionBlock, string>
}

export function documentContext(model: DocumentModel): DocumentContextValue {
	const toc: TocEntry[] = []
	const anchors = new Map<SectionBlock, string>()
	const walk = (blocks: Block[]): void => {
		for (const block of blocks) {
			if (block.type !== 'section') {
				continue
			}
			if (block.toc && block.heading !== undefined) {
				const id = `print-section-${toc.length + 1}`
				anchors.set(block, id)
				toc.push({ id, level: block.level, heading: block.heading })
			}
			walk(block.blocks)
		}
	}
	walk(model.blocks)
	return { header: model.header, toc, anchors }
}

export const DocumentContext = createContext<DocumentContextValue>()

export function useDocument(): DocumentContextValue | undefined {
	return useContext(DocumentContext)
}
