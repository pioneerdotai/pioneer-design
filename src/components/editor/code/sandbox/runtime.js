// Evaluated only inside QuickJS. No host functions or objects cross the boundary.
globalThis.runDesignJSX = function (run, tags, helpers) {
  function element(type, props, ...children) {
    const { __source, __self, ...values } = props ?? {}
    const items = children.flat(Infinity).filter(child => child != null && child !== false)
    if (typeof type === 'function') return type({ ...values, children: items })
    if (type === '') return items
    const node = { type, props: values, children: items }
    if (__source) node.source = __source.lineNumber
    return node
  }

  const describe = name => (...args) => ({ __openPencilHelper: name, args })
  let refs = 0
  const collections = []
  function defineVars(collection, values, options = {}) {
    const index = collections.push({ collection, values, options, modes: [] }) - 1
    return Object.fromEntries(Object.keys(values).map(key => [key, describe('variable')(index, key)]))
  }
  function defineMode(vars, mode, values) {
    const index = Object.values(vars)[0]?.args[0]
    if (!collections[index]) throw new Error('defineMode() takes the variables defineVars() returned')
    collections[index].modes.push({ mode, values })
    return describe('mode')(index, mode)
  }
  function helper(name) {
    if (name === 'ref') return () => describe('ref')(++refs)
    if (name === 'defineVars') return defineVars
    if (name === 'defineMode') return defineMode
    return describe(name)
  }
  try {
    const value = run(element, '', ...tags, ...helpers.map(helper))
    if (value === undefined) throw new Error('Design JSX must return an OpenPencil element.')
    return JSON.stringify({ value, collections }, (_, item) => {
      if (typeof item === 'number' && !Number.isFinite(item))
        throw new Error('Design JSX output contains an invalid number.')
      if (['undefined', 'symbol', 'function'].includes(typeof item))
        throw new Error('Design JSX output must contain plain structured data only.')
      return item
    })
  } catch (error) {
    return JSON.stringify({ error: String(error?.message ?? error).slice(0, 500) })
  }
}
