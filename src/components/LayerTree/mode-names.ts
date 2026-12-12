import type { SceneGraph } from '@open-pencil/scene-graph'

/** The names of the variable modes set on a layer itself, tagged after its name as in Figma. */
export function layerModeNames(
  graph: SceneGraph,
  variableModes: Readonly<Record<string, string>> | undefined
): string[] {
  return Object.entries(variableModes ?? {}).flatMap(([collectionId, modeId]) => {
    const collection = graph.variableCollections.get(collectionId)
    const mode = collection?.modes.find((candidate) => candidate.modeId === modeId)
    return mode ? [mode.name] : []
  })
}
