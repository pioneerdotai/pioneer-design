import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Motion } from '@open-pencil/scene-graph/variables'
import type { MotionControl, MotionPatch } from '@open-pencil/vue/controls/motion'

// @open-pencil/vue 0.18.0 exports these helpers in JS but omits them from its declarations.
declare module '@open-pencil/vue/controls/motion' {
  export function motionControl(graph: SceneGraph, motion: Motion): MotionControl
  export function setMotion<T extends Motion>(motion: T, patch: MotionPatch): T
  export function bindMotion<T extends Motion>(
    graph: SceneGraph, motion: T, field: 'duration' | 'easing', variableId: string | null
  ): T
}
