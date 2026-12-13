import { computed, type Component } from 'vue'
import IconSmilePlus from '~icons/lucide/smile-plus'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ToolbarEntry } from '@/components/toolbar/layout'
import { toolIcons, type WorkspaceTool } from '@/components/icons'

export function useToolLabels() {
  const tools = useMessages('tools')
  return computed<Record<WorkspaceTool, string>>(() => ({
    SELECT: tools.value.move,
    FRAME: tools.value.frame,
    SECTION: tools.value.section,
    RECTANGLE: tools.value.rectangle,
    ELLIPSE: tools.value.ellipse,
    LINE: tools.value.line,
    POLYGON: tools.value.polygon,
    STAR: tools.value.star,
    PEN: tools.value.pen,
    PENCIL: tools.value.pencil,
    TEXT: tools.value.text,
    SPEC: tools.value.spec,
    STICKY: tools.value.sticky,
    SHAPE_WITH_TEXT: tools.value.shape,
    CONNECTOR: tools.value.connector,
    HAND: tools.value.hand,
    EYEDROPPER: tools.value.eyedropper,
    SCALE: tools.value.scale
  }))
}

/** Names for everything the toolbar can show, tools and commands alike. */
export function useToolbarEntryLabels() {
  const toolLabels = useToolLabels()
  const panels = useMessages('panels')
  return computed<Record<ToolbarEntry, string>>(() => ({
    ...toolLabels.value,
    'insert-icon': panels.value.insertIcon
  }))
}

export const toolbarEntryIcons: Readonly<Record<ToolbarEntry, Component>> = {
  ...toolIcons,
  'insert-icon': IconSmilePlus
}
