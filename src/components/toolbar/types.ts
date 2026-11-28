import type { Component } from 'vue'

import type { WorkspaceTool } from '@/components/icons'

import type { ComponentUI } from '@/components/ui/types'
import type { ToolbarTheme } from '@/theme/toolbar'

export interface ToolbarActionItem {
  icon: Component
  label: string
  action: () => void
}

export type ToolbarUI = ComponentUI<ToolbarTheme>

export type ToolLabels = Record<WorkspaceTool, string>
export type ToolIconMap = Record<WorkspaceTool, Component>
