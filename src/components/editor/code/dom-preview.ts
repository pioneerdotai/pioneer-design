import type { ComponentStyling } from '@open-pencil/dom-css/export'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { networkResourceFetch, pageResourceFetch } from '@open-pencil/core/io/remote'
import type { CodeEditSession } from './live-preview'

export async function renderHTML(source: string, styling: ComponentStyling) {
  const [{ browserHTMLToDesignDocument, browserTailwindHTMLToDesignDocument }, { sceneGraphFromStyledHTML }] =
    await Promise.all([
      import('@open-pencil/dom-css/browser'),
      import('@open-pencil/core/io/formats/html/layers')
    ])
  const fetch = pageResourceFetch(networkResourceFetch(async () => Response.error()))
  const styled =
    styling === 'css'
      ? await browserHTMLToDesignDocument(source, { fetch })
      : await browserTailwindHTMLToDesignDocument(source, classNames(source), {
          fetch,
          loadStylesheet: async () => (await import('tailwindcss/index.css?raw')).default
        })
  return sceneGraphFromStyledHTML(styled)
}

// A template keeps images, stylesheets and scripts inert during class discovery.
function classNames(source: string) {
  const template = document.createElement('template')
  template.innerHTML = source
  return [...template.content.querySelectorAll('[class]')].flatMap((node) => [...node.classList])
}

// Keep the live graph, page and siblings. Imported IDs belong to a temporary document.
export function insertHTML(
  graph: SceneGraph,
  preview: SceneGraph,
  session: CodeEditSession
): { id: string; keepChildrenIds?: string[] }[] {
  const roots = preview.getChildren(preview.getPages()[0].id)
  if (!roots.length) throw new Error('HTML produced no visible layers.')
  function insert(node: SceneNode, parent: string, origin = { x: node.x, y: node.y }): string {
    const { id, parentId: _parent, childIds: _children, type, ...fields } = node
    const created = graph.createNode(type, parent, { ...fields, ...origin })
    for (const child of preview.getChildren(id)) insert(child, created.id)
    return created.id
  }
  for (const [key, bytes] of preview.images) graph.images.set(key, bytes)
  return roots.map((node, i) => ({
    id: insert(
      node,
      session.targetParentId,
      session.origins[i] ?? {
        x: session.fallbackOrigin.x + node.x - roots[0].x,
        y: session.fallbackOrigin.y + node.y - roots[0].y
      }
    )
  }))
}
