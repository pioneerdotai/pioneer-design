import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shallowReactive } from 'vue'
import { createDefaultEditorState } from '@open-pencil/core'
import { createCanvasPaneRegistry } from '../src/components/editor/panes/registry'
import { createEditorPreparationController } from '../src/components/editor/preparation/controller'
import type { EditorPreparation } from '../src/components/editor/preparation/types'
import { resolveDesignJSXValidationLimits } from '../src/components/editor/code/sandbox/types'
import { validateDesignJSXOutput } from '../src/components/editor/code/sandbox/validate'
import { catalogRequest, catalogSource } from '../src/shared/font-catalogs'
import { accessIconPreferences, iconPreferences } from '../src/server/pioneer/icon-preferences'

test('nested views keep their zoom, page and selection across activation and closing', () => {
  const state = shallowReactive(createDefaultEditorState('page-a'))
  const views = createCanvasPaneRegistry(state)
  const first = views.activePaneId.value
  state.zoom = 2
  state.selectedIds = new Set(['layer'])
  const right = views.splitPane(first, 'horizontal')!
  expect(state.selectedIds.size).toBe(0)
  state.currentPageId = 'page-b'
  state.zoom = 0.25
  const down = views.splitPane(right.id, 'vertical')!
  expect(views.visiblePaneCount.value).toBe(3)
  state.zoom = 4
  state.renderVersion += 10
  const last = state.renderVersion
  views.setActivePane(first)
  expect(state.renderVersion).toBeGreaterThan(last)
  expect(state).not.toHaveProperty('viewportWidth')
  expect(state.currentPageId).toBe('page-a')
  expect(state.selectedIds.has('layer')).toBe(true)
  expect(state.zoom).toBe(2)
  expect(views.getPaneView(right.id)?.currentPageId).toBe('page-b')
  expect(views.getPaneView(right.id)?.zoom).toBe(0.25)
  expect(views.getPaneView(down.id)?.zoom).toBe(4)
  expect(views.closePane(first)).toBe(true)
  expect(views.closePane(right.id)).toBe(true)
  expect(views.activePaneId.value).toBe(down.id)
  expect(views.closePane(down.id)).toBe(false)
  expect(views.setActivePane(first)).toBe(false)
})

test('a page waits for a complete frame of its own scene and discards an older wait', async () => {
  const state = { preparation: null as EditorPreparation | null }
  const controller = createEditorPreparationController(state)
  const detach = controller.attachCanvas()
  try {
    const opening = controller.begin({ kind: 'document-open' })
    const waiting = controller.waitForPresentation(opening.id, { renderVersion: 5, sceneVersion: 1 })
    const page = controller.begin({ kind: 'page-switch' })
    await waiting
    expect(opening.signal.aborted).toBe(true)
    opening.complete()
    expect(state.preparation?.id).toBe(page.id)
    let shown = false
    const frame = controller.waitForPresentation(page.id, { renderVersion: 7, sceneVersion: 2 })
      .then(() => { shown = true })
    controller.acknowledgePresentation({ renderVersion: 8, sceneVersion: 1 })
    controller.acknowledgePresentation({ renderVersion: 6, sceneVersion: 2 })
    await Promise.resolve()
    expect(shown).toBe(false)
    controller.acknowledgePresentation({ renderVersion: 9, sceneVersion: 2 })
    await frame
    expect(shown).toBe(true)
    page.complete()
    expect(state.preparation).toBeNull()
  } finally {
    detach()
    controller.dispose()
  }
})

test('existing icon preferences gain editor defaults and changes stay per user', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'design-prefs-'))
  try {
    const folder = join(directory, 'icon-preferences')
    await mkdir(folder)
    const key = createHash('sha256').update('alice').digest('hex')
    const legacy = { recentIcons: [], lastIconSet: 'lucide', layerLayout: 'legacy' }
    await writeFile(join(folder, key + '.json'), JSON.stringify(legacy))
    const initial = await accessIconPreferences(directory, 'alice')
    expect(initial).toMatchObject({ ...legacy, zoomSpeed: 1, showMinimap: true, codeStyling: 'tailwind' })
    const patch = {
      codeStyling: 'tailwind-variants', zoomSpeed: 0.5, workspaceLayout: 'layout', showMinimap: false,
      designCheckPreset: 'strict', disabledDesignRules: ['no-empty-frames'] as string[], showDesignIssues: true,
      snapping: { geometry: true, objects: false, pixelGrid: true },
      fontProviders: { google: false, fontsource: true, bunny: false, fontshare: true },
    } as const
    await accessIconPreferences(directory, 'alice', patch)
    await accessIconPreferences(directory, 'alice', { onlineFonts: false })
    expect(await accessIconPreferences(directory, 'alice')).toMatchObject({ ...legacy, ...patch, onlineFonts: false })
    expect(await accessIconPreferences(directory, 'bob')).toMatchObject({
      codeStyling: 'tailwind', zoomSpeed: 1, workspaceLayout: null, designCheckPreset: 'recommended', disabledDesignRules: [], showDesignIssues: false,
    })
    expect(iconPreferences.partial().safeParse({ designCheckPreset: 'unknown' }).success).toBe(false)
    expect(iconPreferences.partial().safeParse({ codeStyling: 'unknown' }).success).toBe(false)
    expect(iconPreferences.partial().safeParse({ zoomSpeed: -1 }).success).toBe(false)
    expect(iconPreferences.partial().safeParse({ snapping: { geometry: true } }).success).toBe(false)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('the font catalog forwards only the selected family and axes to a fixed stylesheet', () => {
  const url = new URL('https://fonts.googleapis.com/css2?family=STIX+Two+Text:ital,wght@0,400..700&text=Private')
  const request = new URL(catalogRequest(url)!, 'https://design.local')
  expect(request.searchParams.has('text')).toBe(false)
  const source = catalogSource(request.pathname.slice(1), request.searchParams)
  expect(source?.origin).toBe('https://fonts.googleapis.com')
  expect(source?.searchParams.get('family')).toBe('STIX Two Text:ital,wght@0,400..700')
  expect(catalogRequest(new URL('https://example.org/css2?family=Inter'))).toBeUndefined()
  expect(catalogSource('google-font-css', new URLSearchParams({ family: 'Inter&text=Private' }))).toBeUndefined()
})

test('CD-03 JSX validates structured output and shares the budget with variable collections', () => {
  const limits = resolveDesignJSXValidationLimits({ elements: 1, arrayLength: 5, depth: 6, objectKeys: 4 })
  const node = { type: 'frame', props: {}, children: [] }
  expect(validateDesignJSXOutput(node, limits)).toEqual([node])
  expect(() => validateDesignJSXOutput([node, node], limits)).toThrow('too many elements')
  expect(() => validateDesignJSXOutput(node, limits, [node])).toThrow('too many elements')
  expect(() => validateDesignJSXOutput(node, limits, Array(6).fill('a'))).toThrow('array that is too long')
  expect(() => validateDesignJSXOutput(node, { ...limits, outputBytes: 20 })).toThrow('output is too large')
  expect(() => validateDesignJSXOutput(node, { ...limits, depth: 1 })).toThrow('too deeply nested')
  expect(() => validateDesignJSXOutput(node, { ...limits, objectKeys: 2 })).toThrow('too many object properties')
  expect(() => validateDesignJSXOutput({ ...node, props: { width: Infinity } }, limits)).toThrow('invalid number')
  for (const key of ['constructor', '__proto__', 'prototype']) {
    expect(() => validateDesignJSXOutput(node, limits, [{ [key]: 1 }])).toThrow('blocked key')
  }
})
