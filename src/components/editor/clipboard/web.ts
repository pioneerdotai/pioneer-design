// Link matching adapted from OpenPencil v0.18.0, src/app/editor/clipboard/paste/web.ts
// (MIT, see licenses/OpenPencil.txt).
import type { Editor, PastedTextLink } from '@open-pencil/core'
import { networkResourceFetch, pageResourceFetch } from '@open-pencil/core/io/remote'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { messageStores } from '@open-pencil/vue/i18n'
import { escapeRegExp } from 'es-toolkit'
import type { Contents } from './system'

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

function linkURL(href: string): string | null {
  try {
    return LINK_PROTOCOLS.has(new URL(href).protocol) ? href : null
  } catch {
    return null
  }
}

function parseHTML(markup: string): Document {
  const doc = document.implementation.createHTMLDocument()
  const template = doc.createElement('template')
  template.innerHTML = markup
  doc.body.append(template.content)
  return doc
}

/**
 * Whether copied text is HTML source, as copied from an editor: it starts with a tag and parses
 * to elements. Its own HTML then is the editor's highlighted rendering, not the markup.
 */
export function isHTMLMarkup(text: string): boolean {
  const trimmed = text.trimStart()
  if (!/^<[a-zA-Z!]/.test(trimmed)) return false
  return parseHTML(trimmed).body.children.length > 0
}

/**
 * The HTML that Paste as layers lays out: copied HTML source as written, else what a web page
 * put on the clipboard. Null when the copy holds neither.
 */
export function layerMarkup({ html, text }: Pick<Contents, 'html' | 'text'>): string | null {
  if (isHTMLMarkup(text)) return text
  return html.trim().length > 0 ? html : null
}

function collapseSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The words, matched across any run of whitespace, as the page's text and its plain text differ. */
function wordsPattern(words: string): RegExp {
  return new RegExp(words.split(' ').map(escapeRegExp).join('\\s+'), 'g')
}

/** Elements whose text the page does not show, so it is not in the copied plain text. */
const UNSHOWN_TAGS = new Set(['head', 'noscript', 'script', 'style', 'template', 'title'])

function isUnshown(element: Element): boolean {
  if (UNSHOWN_TAGS.has(element.tagName.toLowerCase()) || element.hasAttribute('hidden')) return true
  return element instanceof HTMLElement && element.style.display === 'none'
}

/**
 * The page's links, each with the shown text before it: what the copied plain text holds of the
 * page, as hidden elements and scripts leave nothing there.
 */
function linksWithShownText(document: Document): { anchor: Element; before: string }[] {
  const walker = document.createTreeWalker(
    document.body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) =>
        node instanceof Element && isUnshown(node)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT
    }
  )
  const links: { anchor: Element; before: string }[] = []
  let shown = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      if (node.matches('a[href]')) links.push({ anchor: node, before: shown })
    } else {
      shown += node.textContent ?? ''
    }
  }
  return links
}

/**
 * The copied text with the links its page had, as Figma keeps them on paste. Each `<a href>` is
 * found as the same occurrence of its words in the text as in the shown text of the page, so a
 * repeated word links where the page linked it and a line break inside the link does not lose
 * it. Like Figma, only the copied plain text is pasted; a copy of HTML alone pastes no text.
 */
export function pastedText({ html, text }: Pick<Contents, 'html' | 'text'>): {
  text: string
  links: PastedTextLink[]
} {
  const links: PastedTextLink[] = []
  if (!html || text.length === 0 || isHTMLMarkup(text)) return { text, links }
  // The plain text is scanned once for each link text, however many links share it.
  const matches = new Map<string, RegExpExecArray[]>()
  const matchesOf = (words: string) => {
    let found = matches.get(words)
    if (!found) {
      found = [...text.matchAll(wordsPattern(words))]
      matches.set(words, found)
    }
    return found
  }
  for (const { anchor, before } of linksWithShownText(parseHTML(html))) {
    const words = collapseSpace(anchor.textContent)
    const url = linkURL(anchor.getAttribute('href') ?? '')
    if (!words || !url) continue
    const occurrence = collapseSpace(before).match(wordsPattern(words))?.length ?? 0
    const match = matchesOf(words).at(occurrence)
    if (match?.index !== undefined) links.push({ start: match.index, length: match[0].length, url })
  }
  return { text, links }
}

// Layout happens in the SDK's sandboxed measuring frame. External resources
// use the browser's origin policy and never carry Pioneer credentials.
export async function pasteLayers(editor: Editor, markup: string, point: Vector, current: () => boolean, replaceText = false) {
  const [browser, { HTML_IMPORT_VIEWPORT, loadPageFontFaces }] = await Promise.all([
    import('@open-pencil/dom-css/browser'), import('@open-pencil/core/io/formats/html/layers'),
  ])
  if (!current()) return
  const target = editor.htmlPasteTarget()
  const viewport = { ...HTML_IMPORT_VIEWPORT, width: target.width ?? HTML_IMPORT_VIEWPORT.width }
  const fetch = pageResourceFetch(networkResourceFetch((url, options) =>
    globalThis.fetch(url, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer' })))
  const styled = await browser.browserHTMLToDesignDocument(markup, { compute: { layout: true, viewport }, fetch })
  if (!current()) return
  const snapshot = await editor.prepareStyledHTML(styled, { pageFamilies: await loadPageFontFaces(styled, fetch) })
  if (!current()) return
  if (!snapshot) throw new Error(messageStores.files.get().htmlPasteEmpty)
  const now = editor.htmlPasteTarget()
  if (target.id !== now.id || target.width !== now.width) throw new Error('Paste target changed. Please paste again.')
  // Keep the text if layout failed, the user made another edit or changed selection.
  const textStep = replaceText ? editor.undo.peekUndo() : undefined
  if (textStep) editor.undoAction()
  try {
    await editor.pasteSnapshot(snapshot, point)
  } finally {
    // A refused paste may create no undo step. Restore only this text paste.
    if (textStep && editor.undo.peekRedo() === textStep) editor.redoAction()
  }
}

export type LayerOffer = { current: () => boolean; convert: () => Promise<void> }

export async function pasteWeb(editor: Editor, contents: Contents, point: Vector, asLayers: boolean,
  active: () => boolean, offer: (action: LayerOffer) => void) {
  const markup = layerMarkup(contents)
  if (asLayers || !contents.text.trim()) {
    if (!markup) throw new Error(asLayers ? messageStores.files.get().noHTMLToPasteAsLayers : 'Nothing to paste.')
    if (!asLayers && !(await import('@open-pencil/dom-css/browser')).browserHTMLHasBoxes(markup)) return
    return pasteLayers(editor, markup, point, active)
  }
  const { text, links } = pastedText(contents)
  const id = await editor.pasteText(text, point.x, point.y, links)
  if (!id || !markup || !active() || editor.undo.undoLabel !== 'Paste text') return
  const step = editor.undo.peekUndo()
  const current = () => active() && !!step && editor.undo.peekUndo() === step &&
    editor.state.selectedIds.size === 1 && editor.state.selectedIds.has(id) && editor.graph.getNode(id)?.text === text
  if (!current()) return
  if (markup !== text && !(await import('@open-pencil/dom-css/browser')).browserHTMLHasBoxes(markup)) return
  if (current()) offer({ current, convert: () => pasteLayers(editor, markup, point, current, true) })
}
