<script setup lang="ts">
import { ContextMenuTrigger } from 'reka-ui'

// Reka's context menu trigger forces `pointer-events: auto`, so it takes presses even while an
// open select, menu, or dialog has turned them off for the page. A press meant only to close that
// layer then acted on the trigger: on the canvas behind a picker it cleared the selection and
// closed the picker. Unsetting the value restores normal pointer-event inheritance.
</script>

<template>
  <ContextMenuTrigger :style="{ pointerEvents: undefined }">
    <slot />
  </ContextMenuTrigger>
</template>
