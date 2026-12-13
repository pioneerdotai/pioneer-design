import type { CodeSource } from '@/components/editor/code/templates'
import { issueDetail, ruleTitle, type DesignCheckMessages } from '@/components/design-check/model/format'
import type { DesignIssue } from '@/components/design-check/model/issues'

/** A design issue on a layer, shown on the code that produces the layer. */
export interface LayerIssue {
  nodeId: string
  severity: 'error' | 'warning' | 'info'
  message: string
  /** Attribute names that carry the offending value, most specific first. */
  props: readonly string[]
}

const PADDING_PROPS: Record<string, readonly string[]> = {
  itemSpacing: ['gap'],
  paddingTop: ['pt', 'py', 'p'],
  paddingRight: ['pr', 'px', 'p'],
  paddingBottom: ['pb', 'py', 'p'],
  paddingLeft: ['pl', 'px', 'p']
}

function stringData(issue: DesignIssue, key: string): string | undefined {
  const value = issue.data?.[key]
  return typeof value === 'string' ? value : undefined
}

/** The Design JSX props the exporter writes for the value a rule reports. */
function designJSXProps(issue: DesignIssue): readonly string[] {
  switch (issue.ruleId) {
    case 'color-contrast':
      return ['color']
    case 'min-text-size':
      return ['size']
    case 'touch-target-size':
      return ['w', 'h']
    case 'consistent-radius':
      return ['rounded']
    case 'consistent-spacing':
      return PADDING_PROPS[stringData(issue, 'property') ?? ''] ?? []
    case 'no-hardcoded-colors':
      return stringData(issue, 'paint') === 'stroke' ? ['stroke'] : ['bg', 'color']
    case 'effect-style-required':
      return ['shadow', 'blur']
    default:
      return []
  }
}

/** Generated markup's class holds its layer's name and styles, or its Tailwind utilities. */
const CLASS_PROPS: Record<Exclude<CodeSource, 'design-jsx'>, readonly string[]> = {
  'html-css': ['class'],
  vue: ['class'],
  react: ['className'],
}

/**
 * Errors and warnings as code issues, matching the canvas markers: suggestions stay in the
 * Check panel so the editor does not underline most of a generated document.
 */
export function codeLayerIssues(
  issues: readonly DesignIssue[],
  source: CodeSource,
  messages: DesignCheckMessages
): LayerIssue[] {
  return issues
    .filter((issue) => issue.severity !== 'info')
    .map((issue) => {
      const detail = issueDetail(issue, messages)
      const title = ruleTitle(issue.ruleId, messages)
      return {
        nodeId: issue.nodeId,
        severity: issue.severity,
        message: detail ? `${title} · ${detail}` : title,
        props: source === 'design-jsx' ? designJSXProps(issue) : CLASS_PROPS[source]
      }
    })
}
