export const zoomSpeeds = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2] as const
export const editorDefaults = {
  workspaceLayout: null as string | null,
  zoomSpeed: 1 as number,
  showMinimap: true,
  snapping: { geometry: true, objects: true, pixelGrid: true },
  onlineFonts: true,
  fontProviders: { google: true, fontsource: true, bunny: false, fontshare: false },
}
