import { computed, inject, onScopeDispose, provide, shallowRef, type InjectionKey } from 'vue'
import { useEventListener, useTimeoutFn } from '@vueuse/core'
import { getNodeEditCapability, resolveEditorProfile, type Editor } from '@open-pencil/core'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { formatShortcut } from '@open-pencil/vue/editor/commands'
import { hasDocumentTextSelection, isEditing, isInputElement, type EditorShortcut } from '@open-pencil/vue/editor/keyboard'
import { useMenuModel, type MenuEntry } from '@open-pencil/vue/editor/menu-model'
import { useMessages } from '@open-pencil/vue/i18n'
import { copyAs, copyLayers, type Format } from './system'
import { captureTarget, paste, type PasteMode } from './paste'
import type { LayerOffer } from './web'
import { useEditorStore } from '../context/document-editor'
import { useWorkspaceCommands } from '../commands'
import { editorPreferences, setMinimapShown } from '@/client/editor-preferences'

type Command = 'copy' | 'cut' | 'copyProperties' | PasteMode | Format
const keys = {
  copy: 'Mod+C', cut: 'Mod+X', paste: 'Mod+V', replace: 'Mod+Shift+R',
  copyProperties: 'Mod+Alt+C', pasteProperties: 'Mod+Alt+V', png: 'Mod+Shift+C',
} as const
type Commands = { allowed: (command: Command) => boolean; run: (command: Command, here?: Vector) => void }
const commands: InjectionKey<Commands> = Symbol('editor-clipboard')

export function provideClipboard(editor: Editor, ready: () => boolean) {
  const common = useMessages('common')
  const files = useMessages('files')
  const notice = shallowRef<{ message: string; offer?: LayerOffer }>()
  const dismiss = () => { notice.value = undefined }
  const timer = useTimeoutFn(dismiss, 6000, { immediate: false })
  let disposed = false
  let sequence = 0
  function notify(message: string, offer?: LayerOffer) {
    if (disposed) return
    notice.value = { message, offer }
    timer.start()
  }
  const stop = editor.onEditorEvent('clipboard:images-missing', ({ missing }) => {
    notify(missing === 1 ? files.value.clipboardImageFetchFailed : files.value.clipboardImagesFetchFailed({ count: missing }))
  })
  onScopeDispose(() => { disposed = true; stop() })

  const { state } = editor
  function allowed(command: Command) {
    if (disposed || !ready() || state.editingTextId || resolveEditorProfile(state).live !== null) return false
    const count = state.selectedIds.size
    if (command === 'paste' || command === 'layers') return !state.hostRestrictions.readOnly
    if (!count) return false
    switch (command) {
      case 'cut': case 'replace': case 'pasteProperties':
        void state.sceneVersion
        return !state.hostRestrictions.readOnly && [...state.selectedIds].every(id => {
          const node = editor.graph.getNode(id)
          return node && !node.locked && getNodeEditCapability(editor.graph, id).editable
        })
      case 'copyProperties': return count === 1
      case 'text': return count === 1 && editor.getSelectedNode()?.type === 'TEXT'
      case 'markdown': return [...state.selectedIds].every(id => editor.graph.getNode(id)?.type === 'SPEC')
      default: return true
    }
  }

  function failed(error: unknown) {
    if (error instanceof DOMException && error.name === 'NotAllowedError')
      notify('Clipboard access was denied. Try the system Copy or Paste command.')
    else notify(error instanceof Error ? error.message : 'Clipboard operation failed.')
  }

  async function execute(command: Command, here?: Vector, event?: ClipboardEvent) {
    if (!allowed(command)) return
    dismiss()
    const current = ++sequence
    const page = state.currentPageId
    const active = () => current === sequence && page === state.currentPageId &&
      allowed(command === 'replace' || command === 'pasteProperties' ? command : 'paste')
    try {
      switch (command) {
        case 'cut': case 'copy': case 'copyProperties': {
          const target = captureTarget(editor)
          await copyLayers(editor, command === 'copyProperties')
          if (command === 'cut' && active() && target() && allowed('cut')) editor.deleteSelected()
          if (command === 'copyProperties' && current === sequence) notify(common.value.copied)
          return
        }
        case 'paste': case 'replace': case 'layers': case 'pasteProperties':
          await paste(editor, command, active, offer => notify(files.value.pastedAsText, offer), here, event)
          return
        default:
          await copyAs(editor, command)
          if (current === sequence) notify(common.value.copied)
      }
    } catch (error) {
      if (current === sequence) failed(error)
    }
  }
  const run = (command: Command, here?: Vector) => { void execute(command, here) }
  provide(commands, { allowed, run })

  // Native C/X/V events also cover the OS Edit menu. Keep input fields, text
  // editing, code selections and dialogs on their own clipboard paths.
  function ownsEvent(event: Event) {
    return !event.defaultPrevented && !isEditing(event) && !isInputElement(document.activeElement) &&
      !event.composedPath().some(el => el instanceof Element && el.matches('[role=dialog],[role=menu],[role=listbox]'))
  }
  for (const command of ['copy', 'cut', 'paste'] as const) {
    useEventListener(window, command, (event: ClipboardEvent) => {
      if (!ownsEvent(event) || !allowed(command) || (command !== 'paste' && hasDocumentTextSelection())) return
      event.preventDefault()
      void execute(command, undefined, event)
    })
  }
  // Middle drag pans the canvas. WebKitGTK would paste the primary selection on release.
  useEventListener(window, 'pointerup', event => {
    if (event.button === 1 && event.target instanceof HTMLCanvasElement && ownsEvent(event)) event.preventDefault()
  }, { capture: true })
  const shortcuts: EditorShortcut[] = (['replace', 'copyProperties', 'pasteProperties', 'png'] as const)
    .map(id => ({ id, keys: keys[id], run: () => run(id) }))
  function convert() {
    const offer = notice.value?.offer
    dismiss()
    if (offer?.current()) void offer.convert().catch(failed)
  }
  return { shortcuts, notice, dismiss, convert, common }
}

export function useDesignMenus(contextPoint?: () => Vector | undefined) {
  const clipboard = inject(commands)
  if (!clipboard) throw new Error('Missing editor clipboard')
  const { allowed, run } = clipboard
  const model = useMenuModel()
  const actions = useWorkspaceCommands()
  const store = useEditorStore()
  const settings = useMessages('settings')
  const menu = useMessages('menu')
  function entries(context: boolean): MenuEntry[] {
    const t = menu.value
    const labels = {
      copy: t.copy, cut: t.cut, paste: context && contextPoint ? t.pasteHere : t.paste,
      replace: t.pasteToReplace, layers: t.pasteAsLayers, copyProperties: t.copyProperties,
      pasteProperties: t.pasteProperties, text: t.copyAsText, svg: t.copyAsSVG, png: t.copyAsPNG,
      jsx: t.copyAsJSX, markdown: t.copyAsMarkdown, id: t.copyNodeId, xpath: t.copyXPath,
    }
    const point = context ? contextPoint?.() : undefined
    function item(command: Command): MenuEntry {
      return {
        label: labels[command],
        disabled: !allowed(command),
        shortcut: command in keys ? formatShortcut(keys[command as keyof typeof keys]) : undefined,
        action: () => run(command, command === 'paste' || command === 'layers' ? point : undefined),
      }
    }
    const items = [item('copy'), item('cut'), item('paste'), item('replace'), item('layers')]
    const properties = [item('copyProperties'), item('pasteProperties')]
    if (!context) items.push(...properties)
    if (allowed('copy')) {
      const sub = [item('text'), item('svg'), item('png'), item('jsx')]
      if (allowed('markdown')) sub.push(item('markdown'))
      sub.push(item('id'), item('xpath'))
      if (context) sub.push({ separator: true }, ...properties)
      items.push({ label: t.copyPasteAs, sub })
    }
    return items
  }
  function viewItems(): MenuEntry[] {
    const t = menu.value
    const pane = store.activePaneId.value
    const full = store.visiblePaneCount.value >= store.maxVisiblePanes
    return [
      { label: t.splitRight, disabled: full, shortcut: formatShortcut('Mod+Shift+\\'), action: () => store.splitPane(pane, 'horizontal') },
      { label: t.splitDown, disabled: full, action: () => store.splitPane(pane, 'vertical') },
      { label: t.closeView, disabled: store.visiblePaneCount.value <= 1, action: () => store.closePane(pane) },
      { separator: true },
      { label: t.minimap, checked: editorPreferences.showMinimap, onCheckedChange: setMinimapShown },
      { label: t.toggleUI, shortcut: formatShortcut('Mod+\\'), action: () => { store.state.showUI = !store.state.showUI } },
      { label: settings.value.editing + '…', action: () => { store.settingsOpen.value = true } },
    ]
  }
  const appMenu = computed(() => [...model.appMenu.value.map(group => {
    if (group.label === menu.value.object) return { ...group, items: actions.object() }
    if (group.label === menu.value.arrange) return { ...group, items: actions.arrange() }
    if (group.label === menu.value.view) return { ...group, items: [...group.items, { separator: true } as const, ...actions.view(), ...viewItems()] }
    if (group.label !== menu.value.edit) return group
    const items = group.items.slice()
    items.splice(items.findIndex(entry => entry.separator) + 1, 0, ...entries(false), { separator: true })
    items.push(...actions.edit())
    return { ...group, items }
  }), { label: menu.value.text, items: actions.typography() }])
  const canvasMenu = computed<MenuEntry[]>(() => [...entries(true), { separator: true }, ...model.canvasMenu.value,
    { separator: true }, { label: menu.value.view, sub: viewItems() }])
  return { appMenu, canvasMenu }
}
