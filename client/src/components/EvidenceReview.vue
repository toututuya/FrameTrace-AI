<template>
  <details v-if="items.claims.length" class="evidence-review">
    <summary>
      <span>证据审阅</span>
      <small>{{ reviewedCount }} / {{ items.claims.length }} 条已审</small>
    </summary>
    <div class="review-body" :aria-busy="loading">
      <p v-if="storageWarning" role="status">{{ storageWarning }}</p>
      <ol class="review-list">
        <li v-for="(claim, index) in items.claims" :key="claim.text" class="review-claim">
          <p>{{ claim.text }}</p>
          <ul v-if="claim.evidence.length" class="review-citations">
            <li v-for="(item, position) in claim.evidence" :key="position">
              <button type="button" @click="emit('seek', item.seconds)">
                {{ item.label }}
              </button>
              <span>{{ item.source }}：{{ item.quote }}</span>
            </li>
          </ul>
          <small v-else>当前报告未关联证据</small>
          <select
            :aria-label="`第 ${index + 1} 条结论的审阅状态`"
            :value="decisions[index] || ''"
            :disabled="loading"
            @change="setVerdict(index, $event.target.value)"
          >
            <option value="">待审阅</option>
            <option value="verified" :disabled="!claim.evidence.length">已核验</option>
            <option value="flagged">存疑</option>
          </select>
        </li>
      </ol>
      <details v-if="items.unlinked.length" class="review-unlinked">
        <summary>未关联证据（{{ items.unlinked.length }}）</summary>
        <ul class="review-citations">
          <li v-for="(item, index) in items.unlinked" :key="index">
            <button type="button" @click="emit('seek', item.seconds)">
              {{ item.label }}
            </button>
            <span>{{ item.source }}：{{ item.quote }}</span>
          </li>
        </ul>
      </details>
      <button type="button" class="review-export" :disabled="loading" @click="exportReview">
        导出审阅记录
      </button>
    </div>
  </details>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import {
  extractReviewItems,
  readDecisions,
  reviewMarkdown,
  reviewStorageKey,
} from '../evidenceReview.js'

const props = defineProps({
  content: { type: String, required: true },
  scope: { type: String, required: true },
  title: { type: String, default: '' },
})
const emit = defineEmits(['seek'])
const items = computed(() => extractReviewItems(props.content))
const decisions = ref([])
const storageWarning = ref('')
const loading = ref(false)
const reviewedCount = computed(() => decisions.value.filter(Boolean).length)
const unavailable = '此浏览器无法保存审阅状态，关闭前可先导出记录。'
let storageKey

watch(
  () => [props.content, props.scope],
  async ([report, scope], _previous, onCleanup) => {
    let current = true
    onCleanup(() => {
      current = false
    })
    decisions.value = []
    storageKey = null
    storageWarning.value = ''
    if (!items.value.claims.length) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      const key = await reviewStorageKey(scope, report)
      if (!current) return
      if (!key) {
        storageWarning.value = unavailable
        return
      }
      storageKey = key
      try {
        decisions.value = readDecisions(window.localStorage, key, items.value.claims.length)
      } catch {
        storageWarning.value = '无法读取历史审阅状态，你仍可重新审阅并导出。'
      }
    } catch {
      if (current) storageWarning.value = unavailable
    } finally {
      if (current) loading.value = false
    }
  },
  { immediate: true },
)

function setVerdict(index, verdict) {
  const claim = items.value.claims[index]
  if (!claim || !['', 'verified', 'flagged'].includes(verdict)) return
  if (verdict === 'verified' && !claim.evidence.length) return
  const next = Array.from({ length: items.value.claims.length }, (_, i) => decisions.value[i] || '')
  next[index] = verdict
  decisions.value = next
  if (storageKey) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
      storageWarning.value = ''
    } catch {
      storageWarning.value = unavailable
    }
  }
}

function exportReview() {
  const markdown = reviewMarkdown({
    ...items.value,
    decisions: decisions.value,
    title: props.title,
  })
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'frametrace-evidence-review.md'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<style scoped>
.evidence-review {
  margin: 16px 0 20px;
  border: 1px solid #b9cee8;
  border-radius: 12px;
  background: #f4f8fd;
  color: #192c47;
}
.evidence-review > summary {
  cursor: pointer;
  padding: 12px 14px;
  color: #152c4e;
  font-weight: 650;
}
.evidence-review > summary small {
  margin-left: 0.75rem;
  color: #435b78;
  font-weight: 500;
}
.review-body {
  padding: 0 14px 14px;
}
.review-list {
  margin: 0 0 12px;
  padding-left: 1.5rem;
}
.review-claim {
  padding: 10px 0;
  border-top: 1px solid #d5e2f1;
  overflow-wrap: anywhere;
}
.review-claim p {
  margin: 0 0 8px;
}
.review-claim select {
  display: block;
  margin-top: 8px;
  padding: 5px 8px;
  border: 1px solid #8ba7ca;
  border-radius: 6px;
  background: #fff;
  color: #152c4e;
}
.review-citations {
  display: grid;
  gap: 5px;
  padding: 0;
  list-style: none;
}
.review-citations button,
.review-export {
  border: 1px solid #8ba7ca;
  border-radius: 6px;
  background: #fff;
  color: #153e6c;
  font: inherit;
  cursor: pointer;
}
.review-citations button {
  margin-right: 6px;
  padding: 2px 5px;
  font-variant-numeric: tabular-nums;
}
.review-export {
  margin-top: 12px;
  padding: 6px 10px;
}
.review-unlinked summary {
  cursor: pointer;
}
</style>
