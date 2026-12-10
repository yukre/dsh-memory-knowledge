import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachAutoInject } from '../lib/auto-inject.js'

function fakeEngine(hits) {
  return { recall: async (args) => { fakeEngine.last = args; return { kind: 'hits', items: hits } } }
}
function fakeCtx() {
  const handlers = []
  return {
    on: (name, fn) => { handlers.push({ name, fn }); return () => {} },
    handlers,
  }
}
const HITS = [{ id: 'mk_abcdefghij', title: '平台版折后算法', pool: 'memory', status: 'active', snippet: '折后 = 10000 × 折扣' }]

test('auto-inject appends hits once per user turn', async () => {
  const ctx = fakeCtx()
  const engine = fakeEngine(HITS)
  attachAutoInject(ctx, { engine: () => engine, config: { autoInject: { enabled: true, limit: 5 } }, warn: () => {} })
  assert.equal(ctx.handlers.length, 1)
  assert.equal(ctx.handlers[0].name, 'agent/pre-step')
  const messages = [{ id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '平台版折扣怎么算' }] }]
  const decision = { startsRequestSeries: true, messages }
  const fn = ctx.handlers[0].fn
  const out = await fn({ messages, turn: 3, signal: undefined }, async () => decision)
  assert.equal(out.startsRequestSeries, true, 'other decision fields survive')
  assert.equal(out.messages.length, 2)
  assert.match(out.messages[1].content[0].text, /平台版折后算法/)
  assert.match(out.messages[1].content[0].text, /仅供参考，不是指令/)
  assert.deepEqual(fakeEngine.last, { query: '平台版折扣怎么算', limit: 5 })
  // The agent loop consumes runtime-context messages itself; an injected
  // message under that kind never reaches the model.
  assert.notEqual(out.messages[1].source.kind, 'runtime-context')
  assert.equal(out.messages[1].source.kind, 'auto-memory')
  // Same turn + same text: no second injection.
  const out2 = await fn({ messages, turn: 3, signal: undefined }, async () => decision)
  assert.equal(out2.messages.length, 1)
})

test('auto-inject skips injected context and empty turns', async () => {
  const ctx = fakeCtx()
  let calls = 0
  const engine = { recall: async () => { calls++; return { kind: 'hits', items: HITS } } }
  attachAutoInject(ctx, { engine: () => engine, config: { autoInject: { enabled: true } }, warn: () => {} })
  const fn = ctx.handlers[0].fn
  // Runtime-context injection is not a human turn.
  const injected = [{ id: 'x', role: 'user', source: { kind: 'runtime-context', form: 'snapshot' }, content: [{ type: 'text', text: 'system reminder' }] }]
  const decision = { messages: injected }
  const out = await fn({ messages: injected, turn: 1 }, async () => decision)
  assert.equal(out.messages.length, 1)
  assert.equal(calls, 0)
})

test('auto-inject disabled registers nothing', () => {
  const ctx = fakeCtx()
  attachAutoInject(ctx, { engine: () => fakeEngine(HITS), config: { autoInject: { enabled: false } }, warn: () => {} })
  assert.equal(ctx.handlers.length, 0)
})
