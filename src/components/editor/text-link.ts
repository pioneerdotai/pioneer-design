import { createEventHook } from '@vueuse/core'
import { nextTick } from 'vue'

const show = createEventHook<void>()
const focus = createEventHook<void>()
export const onShowTextLink = show.on
export const onFocusTextLink = focus.on

// The Design tab may need to mount the field before it can receive focus.
export async function requestTextLink() {
  await show.trigger()
  await nextTick()
  await focus.trigger()
}
