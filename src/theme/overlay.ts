/**
 * The surface of everything that floats above the editor: popovers, menus, lists, pickers,
 * and cards. The ring, unlike a border, outlines it in both themes without changing its size.
 */
export const floatingSurface =
  'rounded-xl bg-[var(--design-popover,var(--color-panel))] text-[color:var(--design-popover-foreground,var(--color-surface))] shadow-[0_0_0_1px_var(--color-border),var(--floating-bar-shadow)]'

/** A one-line tooltip: the same edge and shadow on a compact shape. */
export const tooltipSurface =
  'rounded-md bg-[var(--design-popover,var(--color-panel))] text-[color:var(--design-popover-foreground,var(--color-surface))] shadow-[0_0_0_1px_var(--color-border),var(--floating-bar-shadow)]'
