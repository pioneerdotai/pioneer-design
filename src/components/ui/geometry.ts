export function remToPx(rem: number) {
  return rem * Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
}
