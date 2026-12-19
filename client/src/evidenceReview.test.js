import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import test from 'node:test'
import { DEMO_RESULT } from './demoData.js'
import {
  extractReviewItems,
  readDecisions,
  reviewMarkdown,
  reviewStorageKey,
} from './evidenceReview.js'

test('binds only explicitly linked snippets and preserves missing citations', () => {
  const { claims, unlinked } = extractReviewItems(DEMO_RESULT)
  assert.equal(claims.length, 3)
  assert.deepEqual(
    claims.map((claim) => claim.evidence.length),
    [2, 0, 1],
  )
  assert.equal(claims[0].evidence[0].seconds, 125)
  assert.deepEqual(unlinked, [])
})

test('handles old reports, foreign claims, invalid timestamps and code samples', () => {
  const { claims, unlinked } = extractReviewItems(
    [
      '## 核心结论',
      '- 这是原结论。',
      '- 这是原结论。',
      '## 视频证据',
      '- [01:00:02] OCR：旧数据未标注结论。',
      '- [01:02] ASR：另一个片段。（对应结论：其他结论。）',
      '- [00:99] OCR：错误时间。（对应结论：这是原结论。）',
      '```',
      '- [01:32] ASR：示例代码。（对应结论：这是原结论。）',
      '```',
      '## 建议',
      '- [01:00] ASR：此行是建议。',
    ].join('\n'),
  )
  assert.equal(claims.length, 1)
  assert.deepEqual(claims[0].evidence, [])
  assert.deepEqual(
    unlinked.map(({ seconds }) => seconds),
    [3602, 62],
  )
})

test('isolates verdicts by scope and exact report revision', async () => {
  const digest = (scope, report) => reviewStorageKey(scope, report, webcrypto.subtle)
  const key = await digest('user-a/media1', 'report')
  assert.equal(await digest('user-a/media1', 'report'), key)
  assert.notEqual(await digest('user-a/media1', 'updated report'), key)
  assert.notEqual(await digest('user-b/media1', 'report'), key)
  assert.equal(await digest('', 'report'), null)
})

test('normalizes missing and invalid local verdicts', () => {
  const storage = { getItem: () => '["verified","flagged","constructor",{"toString":null}]' }
  assert.deepEqual(readDecisions(storage, 'k', 5), ['verified', 'flagged', '', '', ''])
  assert.deepEqual(readDecisions({ getItem: () => null }, 'k', 1), [''])
})

test('exports verdicts, source and original timecode as escaped Markdown', () => {
  const report = reviewMarkdown({
    title: '视频 <标题>',
    decisions: ['verified', 'flagged'],
    ...extractReviewItems(DEMO_RESULT),
  })
  assert.match(report, /## 1\. 已核验/)
  assert.match(report, /## 2\. 存疑/)
  assert.match(report, /## 3\. 待审阅/)
  assert.match(report, /02:05 · ASR/)
  assert.match(report, /当前报告未关联证据/)
  assert.ok(report.includes('\\<标题\\>'))
})
