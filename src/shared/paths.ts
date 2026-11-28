export function viewBase(base: string | undefined) {
  return base && /^(?:\.\/|(?:\.\.\/)+)$/.test(base) ? base : '/'
}
