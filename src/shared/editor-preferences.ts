export const zoomSpeeds = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2] as const
export const DESIGN_CHECK_PRESETS = ['recommended', 'strict', 'accessibility'] as const
export type DesignCheckPreset = (typeof DESIGN_CHECK_PRESETS)[number]

export const editorDefaults = {
  toolbarLayout: null as { groups: string[][]; hidden: string[] } | null,
  toolbarDock: { side: 'bottom', align: 'center' } as import('../components/toolbar/position').ToolbarDock,
  libraryPriorities: {} as Record<string, number>,
  workspaceLayout: null as string | null,
  codeStyling: 'tailwind' as import('@open-pencil/dom-css/export').ComponentStyling,
  zoomSpeed: 1 as number,
  designCheckPreset: 'recommended' as DesignCheckPreset,
  disabledDesignRules: [] as string[],
  showDesignIssues: false,
  showMinimap: true,
  snapping: { geometry: true, objects: true, pixelGrid: true },
  onlineFonts: true,
  fontProviders: { google: true, fontsource: true, bunny: false, fontshare: false },
}
