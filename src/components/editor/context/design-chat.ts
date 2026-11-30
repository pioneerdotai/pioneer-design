import { inject, provide, type InjectionKey } from 'vue'
import type { Editor } from '@open-pencil/core'
import type { DocumentInfo } from '@/shared/documents'
import type { FloatingChatContext } from '@/components/workspace/workspace-chrome'

type ReadDesignChatContext = (nodeIds?: readonly string[]) => FloatingChatContext | undefined
const designChatContext: InjectionKey<ReadDesignChatContext> = Symbol('design chat context')

export function provideDesignChatContext(
  editor: Editor,
  getDocument: () => DocumentInfo | undefined,
): ReadDesignChatContext {
  const read: ReadDesignChatContext = (nodeIds = []) => {
    const doc = getDocument()
    const page = editor.graph.getPages().find(page => page.id === editor.state.currentPageId)
    if (!doc || !page) return
    const nodes = nodeIds.flatMap(id => editor.getNode(id) ?? [])
    const first = nodes[0]
    const selection = first && (nodes.length > 1 ? `${first.name} +${nodes.length - 1}` : first.name)
    const title = [doc.title, page.name, selection].filter(Boolean).join(' → ')
    const chars = Array.from(title.replace(/\p{Cc}/gu, ' ').trim() || doc.id)
    return {
      label: chars.length <= 160 ? chars.join('') : chars.slice(0, 159).join('') + '…',
      data: {
        document_id: doc.id,
        page_id: page.id,
        ...(nodes.length ? { node_ids: nodes.map(node => node.id) } : {}),
      },
    }
  }
  provide(designChatContext, read)
  return read
}

export function useDesignChatContext() {
  return inject(designChatContext, () => undefined)
}
