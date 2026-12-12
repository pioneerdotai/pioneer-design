<script setup lang="ts">
import { computed } from 'vue'

import { useEditorStore } from '@/components/editor/context/document-editor'
import CanvasSplitNode from '@/components/canvas/CanvasSplitNode.vue'

defineOptions({ inheritAttrs: false })
const store = useEditorStore()
const splitTree = computed(() => store.splitTree.value)
</script>

<template>
  <div data-slot="canvas-split-root" class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
    <CanvasSplitNode :node="splitTree" v-bind="$attrs" />
  </div>
</template>
