<script setup lang="ts">
import { computed } from 'vue'
import NavBadge from '@/components/NavBadge.vue'
import { useMyAnsweredCount } from '@/composables/useSupportCounts'

/**
 * "1" on the header's "?" (and beside Help & support in the account menu)
 * while an answer to one of the rep's questions is waiting. Nothing at all
 * otherwise. Loaded lazily by AppShell: the shell paints first, the number
 * follows.
 */
withDefaults(defineProps<{ variant?: 'header' | 'bar' }>(), { variant: 'header' })

const query = useMyAnsweredCount()
const count = computed(() => query.data.value ?? 0)
const label = computed(() => (count.value === 1 ? '1 answer waiting' : `${count.value} answers waiting`))
</script>

<template>
  <NavBadge v-if="count > 0" :variant="variant" :count="count" :label="label" />
</template>
