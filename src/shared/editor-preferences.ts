export const zoomSpeeds = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2] as const
export const editorDefaults = {
  toolbarLayout: null as { groups: string[][]; hidden: string[] } | null,
  toolbarDock: { side: 'bottom', align: 'center' } as import('../components/toolbar/position').ToolbarDock,
  libraryPriorities: {} as Record<string, number>,
  workspaceLayout: null as string | null,
  zoomSpeed: 1 as number,
  showMinimap: true,
  snapping: { geometry: true, objects: true, pixelGrid: true },
  onlineFonts: true,
  fontProviders: { google: true, fontsource: true, bunny: false, fontshare: false },
}
