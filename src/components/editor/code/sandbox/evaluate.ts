import { DESIGN_JSX_ELEMENTS, DESIGN_JSX_HELPERS, transformDesignJSXProgram } from '@open-pencil/design-jsx'
import { errorMessage } from '@open-pencil/std/errors'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import runtime from './runtime.js?raw'
import {
  DESIGN_JSX_DEFAULT_TIMEOUT_MS,
  DESIGN_JSX_MAX_SOURCE_BYTES,
  resolveDesignJSXValidationLimits,
  type DesignJSXSandboxLimits,
  type DesignJSXSandboxResult
} from './types'
import { validateDesignJSXOutput } from './validate'

const tags = new Map<string, string | Record<string, string>>()
for (const { name, runtimeType } of DESIGN_JSX_ELEMENTS) {
  const [tag, member] = name.split('.')
  const namespace = tags.get(tag)
  if (!member) tags.set(tag, runtimeType)
  else if (typeof namespace === 'object') namespace[member] = runtimeType
  else tags.set(tag, { [member]: runtimeType })
}
const helpers = DESIGN_JSX_HELPERS.map(({ name }) => name)
const parameters = ['__h', '__fragment', ...tags.keys(), ...helpers].join(',')
const args = [JSON.stringify([...tags.values()]), JSON.stringify(helpers)].join(',')
const encoder = new TextEncoder()
let engine: ReturnType<typeof newQuickJSWASMModuleFromVariant> | undefined

// Reuse the compiled WASM module, never a user's globals or runtime. App views
// allow WebAssembly but prohibit the iframe and Worker used by OpenPencil.
export async function evaluateDesignJSX(
  source: string,
  limits: DesignJSXSandboxLimits = {}
): Promise<DesignJSXSandboxResult> {
  if (encoder.encode(source).length > (limits.sourceBytes ?? DESIGN_JSX_MAX_SOURCE_BYTES))
    return { ok: false, error: 'Design JSX source is too large.' }
  try {
    const program = transformDesignJSXProgram(source)
    const bounds = resolveDesignJSXValidationLimits(limits)
    engine ??= newQuickJSWASMModuleFromVariant(variant)
    const context = (await engine).newContext()
    try {
      context.runtime.setMemoryLimit(32 * 1024 * 1024)
      context.runtime.setMaxStackSize(512 * 1024)
      const deadline = performance.now() + (limits.timeoutMs ?? DESIGN_JSX_DEFAULT_TIMEOUT_MS)
      const expired = () => performance.now() >= deadline
      context.runtime.setInterruptHandler(expired)
      const script =
        runtime + '\nrunDesignJSX(function(' + parameters + ') {\n' + program.code + '\n},' + args + ')'
      const result = context.evalCode(script, 'design.jsx', { type: 'global' })
      if (result.error) {
        result.error.dispose()
        throw new Error(
          expired()
            ? 'Design JSX execution timed out.'
            : 'Design JSX execution failed. Check syntax and memory usage.'
        )
      }
      // Only read a primitive string. Never inspect guest objects or invoke their getters here.
      const json = result.value.consume((handle) =>
        context.typeof(handle) === 'string' ? context.getString(handle) : ''
      )
      if (json.length > bounds.outputBytes + 64) throw new Error('Design JSX output is too large.')
      const { value, collections, error } = JSON.parse(json)
      if (typeof error === 'string') throw new Error(error)
      if (!Array.isArray(collections)) throw new Error('Invalid Design JSX output.')
      const roots = validateDesignJSXOutput(value, bounds, collections)
      return { ok: true, roots, collections, lineOffset: program.lineOffset }
    } finally {
      context.dispose()
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}
