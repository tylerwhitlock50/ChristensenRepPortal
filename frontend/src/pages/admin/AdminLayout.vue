<script setup lang="ts">
import { computed } from 'vue'
import { useFeatureFlags } from '@/composables/useAppSettings'
import SectionTabs from '@/components/ui/SectionTabs.vue'

/**
 * The admin section shell: one nav entry ("Admin") fans out here into tabs.
 * A tab bar instead of more top-nav items because the phone bottom bar is
 * already full at four entries. Missions rides the recommendations flag —
 * composing missions nobody can see would just be confusing.
 */
const flags = useFeatureFlags()

const tabs = computed(() => {
  const items: { to: { name: string }; label: string }[] = [
    { to: { name: 'admin-execution' }, label: 'Execution' },
    { to: { name: 'admin-goals' }, label: 'Goals' },
    { to: { name: 'admin-reports' }, label: 'Reports' },
    // A principal's Agency page, for any agency (its book as the ERP assigns it).
    { to: { name: 'admin-agencies' }, label: 'Agencies' },
    { to: { name: 'admin-users' }, label: 'Users' },
  ]
  if (flags.recommendations.value) {
    items.push({ to: { name: 'admin-missions' }, label: 'Missions' })
  }
  items.push(
    // Always visible, not gated on feature.orders: the downloadable-sheet
    // half serves the always-on Intel page either way.
    { to: { name: 'admin-price-lists' }, label: 'Price Lists' },
    { to: { name: 'admin-activity' }, label: 'Activity' },
    { to: { name: 'admin-usage' }, label: 'Usage' },
    { to: { name: 'admin-support' }, label: 'Support' },
    { to: { name: 'admin-settings' }, label: 'Settings' },
  )
  return items
})
</script>

<template>
  <div class="space-y-5">
    <SectionTabs :tabs="tabs" label="Admin sections" />

    <RouterView />
  </div>
</template>
