import { useMessages } from '@open-pencil/vue/i18n'
import { formatShortcut, useEditorCommands, type EditorCommandId } from '@open-pencil/vue/editor/commands'
import type { EditorShortcut } from '@open-pencil/vue/editor/keyboard'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'
import { appPreferences, setDesignIssuesOnCanvas } from '../design-check/model/preferences'
import { openLibraryManager } from '../libraries/model/manager'
import { openPublishLibraryDialog } from '../libraries/model'
import { useEditorStore } from './context/document-editor'
import { requestTextLink } from './text-link'

const alignments = [
  ['arrangeAlignLeft', 'Alt+A', 'horizontal', 'min'],
  ['arrangeAlignCenter', 'Alt+H', 'horizontal', 'center'],
  ['arrangeAlignRight', 'Alt+D', 'horizontal', 'max'],
  ['arrangeAlignTop', 'Alt+W', 'vertical', 'min'],
  ['arrangeAlignMiddle', 'Alt+V', 'vertical', 'center'],
  ['arrangeAlignBottom', 'Alt+S', 'vertical', 'max'],
] as const
const marks = [['bold', 'Mod+B'], ['italic', 'Mod+I'], ['underline', 'Mod+U']] as const
const separator = { separator: true } as const

export function useWorkspaceCommands() {
  const editor = useEditorStore()
  const { state } = editor
  const t = useMessages('menu')
  const panels = useMessages('panels')
  const settings = useMessages('settings')
  const libraries = useMessages('panels/libraries')
  const { menuItem, otherPages, moveSelectionToPage } = useEditorCommands()
  const commands = (...ids: EditorCommandId[]) => ids.map(id => menuItem(id))
  const selected = () => {
    void state.sceneVersion
    return editor.getSelectedNodes()
  }
  const text = () => selected().filter(node => node.type === 'TEXT')
  const editable = () => !state.hostRestrictions.readOnly && state.selectedIds.size > 0
  function rename() {
    if (!editable()) return false
    state.renameSelectionOpen = true
  }
  function format(mark: typeof marks[number][0]) {
    const nodes = text()
    const first = nodes[0]
    if (!first || !editable()) return false
    const updates = mark === 'bold' ? { fontWeight: first.fontWeight >= 700 ? 400 : 700 }
      : mark === 'italic' ? { italic: !first.italic }
      : { textDecoration: first.textDecoration === 'UNDERLINE' ? 'NONE' as const : 'UNDERLINE' as const }
    editor.undo.runBatch('Format text', () => {
      for (const node of nodes) editor.updateNodeWithUndo(node.id, updates, 'Format text')
    })
  }
  function align([,, axis, side]: typeof alignments[number]) {
    if (!editable()) return false
    editor.alignNodes([...state.selectedIds], axis, side)
  }
  const palette = () => { state.paletteOpen = true }
  const rulers = () => { state.showRulers = !state.showRulers }
  const cursors = () => { state.showRemoteCursors = !state.showRemoteCursors }
  function snap(key: keyof typeof state.snappingPreferences) {
    state.snappingPreferences = { ...state.snappingPreferences, [key]: !state.snappingPreferences[key] }
  }
  function zoom(delta: number) {
    const { width, height } = editor.getViewportSize()
    editor.applyZoom(delta, width / 2, height / 2)
  }

  const shortcuts: EditorShortcut[] = [
    { id: 'palette', keys: ['Mod+K', 'Mod+/'], run: palette, view: true },
    { id: 'rename', keys: 'Mod+R', run: rename },
    { id: 'rulers', keys: 'Shift+R', run: rulers, view: true },
    { id: 'cursors', keys: 'Mod+Alt+\\', run: cursors, view: true },
    { id: 'snap-grid', keys: "Mod+Shift+'", run: () => snap('pixelGrid') },
    ...marks.map(([id, keys]) => ({ id, keys, run: () => format(id) })),
    ...alignments.map(item => ({ id: item[0], keys: item[1], run: () => align(item) })),
  ]

  function edit(): MenuEntry[] {
    return [
      { label: 'Command palette…', action: palette, shortcut: formatShortcut('Mod+K') },
      { label: t.value.renameSelection, disabled: !editable(), shortcut: formatShortcut('Mod+R'), action: rename },
    ]
  }
  function object(): MenuEntry[] {
    return [
      ...commands('selection.group','selection.frameSelection','selection.wrapInSection','selection.ungroup'),
      { label: panels.value.insertIcon, disabled: state.hostRestrictions.readOnly, action: () => { state.iconPickerOpen = true } },
      separator, ...commands('selection.toggleMask','selection.toggleVisibility','selection.toggleLock',
        'selection.flipHorizontal','selection.flipVertical'), separator,
      ...commands('selection.booleanUnion','selection.booleanSubtract','selection.booleanIntersect',
        'selection.booleanExclude','selection.flatten','selection.outlineStroke'), separator,
      ...commands('selection.createComponent','selection.createComponentSet','selection.createInstance',
        'selection.createSlot','selection.goToMainComponent','selection.detachInstance','selection.detachIcon'),
      separator,
      { label: t.value.moveToPage, disabled: !editable() || !otherPages.value.length,
        sub: otherPages.value.map(page => ({ label: page.name, action: () => moveSelectionToPage(page.id) })) },
      ...commands('selection.bringForward','selection.bringToFront','selection.sendBackward','selection.sendToBack'),
    ]
  }
  function arrange(): MenuEntry[] {
    return [menuItem('selection.wrapInAutoLayout'), separator,
      ...alignments.map(item => ({ label: t.value[item[0]], shortcut: formatShortcut(item[1]), disabled: !editable(), action: () => align(item) })),
      separator, ...commands('selection.distributeHorizontal','selection.distributeVertical','selection.tidyUp',
        'selection.packHorizontal','selection.packVertical'),
      { label: t.value.autoArrange, sub: commands('selection.arrangeSpread','selection.arrangeCompact','selection.arrangePack',
        'selection.arrangeFlowDown','selection.arrangeFlowRight','selection.arrangeTreeDown','selection.arrangeTreeRight',
        'selection.arrangeRadial','selection.arrangeNetwork') }]
  }
  function typography(): MenuEntry[] {
    return [
      ...marks.map(([mark, keys]) => ({ label: t.value[mark], shortcut: formatShortcut(keys),
        disabled: !editable() || !text().length, action: () => format(mark) })),
      { label: t.value.addLink, shortcut: formatShortcut('Mod+K'), action: requestTextLink,
        disabled: !editable() || editor.getSelectedNode()?.type !== 'TEXT' },
    ]
  }
  function view(): MenuEntry[] {
    const m = t.value
    return [
      { label: m.zoomIn, action: () => zoom(-100), shortcut: formatShortcut('Mod+=') },
      { label: m.zoomOut, action: () => zoom(100), shortcut: formatShortcut('Mod+-') },
      separator,
      { label: m.variables, action: () => { state.variablesOpen = true }, disabled: state.hostRestrictions.readOnly },
      { label: libraries.value.manageLibraries, action: () => openLibraryManager(), disabled: state.hostRestrictions.readOnly },
      { label: libraries.value.publishLibrary, action: openPublishLibraryDialog, disabled: state.hostRestrictions.readOnly },
      { label: settings.value.customizeToolbar, action: () => { state.toolbarSettingsOpen = true }, disabled: state.hostRestrictions.readOnly },
      { label: m.rulers, checked: state.showRulers, shortcut: formatShortcut('Shift+R'), action: rulers },
      { label: m.pixelGrid, checked: state.showPixelGrid !== false, shortcut: formatShortcut("Shift+'"),
        action: () => { state.showPixelGrid = state.showPixelGrid === false; editor.requestRepaint() } },
      { label: m.multiplayerCursors, checked: state.showRemoteCursors, shortcut: formatShortcut('Mod+Alt+\\'), action: cursors },
      { label: m.designIssues, checked: appPreferences.value.designCheck.showOnCanvas, onCheckedChange: setDesignIssuesOnCanvas },
      { label: m.preferences, sub: [
        { label: m.snapToGeometry, checked: state.snappingPreferences.geometry, action: () => snap('geometry') },
        { label: m.snapToObjects, checked: state.snappingPreferences.objects, action: () => snap('objects') },
        { label: m.snapToPixelGrid, checked: state.snappingPreferences.pixelGrid, shortcut: formatShortcut("Mod+Shift+'"), action: () => snap('pixelGrid') },
      ] },
      { label: 'Preview', shortcut: formatShortcut('Mod+Alt+Enter'), action: () => editor.togglePlay() },
    ]
  }
  return { shortcuts, view, edit, object, arrange, typography }
}
