import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachRecallHint, HINT_TEXT } from '../lib/recall-hint.js'
import { resolveConfig } from '../lib/config.js'

function fakeCtx() {
  const handlers = []
  return { on: (name, fn) => { handlers.push({ name, fn }); return () => {} }, handlers }
}
const msg = text => [{ id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }]

test('hint mode appends one reminder per user turn', async () => {
  const ctx = fakeCtx()
  attachRecallHint(ctx, {})
  assert.equal(ctx.handlers[0].name, 'agent/pre-step')
  const messages = msg('之前有定一个策略的')
  const decision = { startsRequestSeries: true, messages }
  const fn = ctx.handlers[0].fn
  const out = await fn({ messages, turn: 4, signal: undefined }, async () => decision)
  assert.equal(out.startsRequestSeries, true)
  assert.equal(out.messages.length, 2)
  assert.equal(out.messages[1].source.kind, 'auto-memory')
  assert.equal(out.messages[1].content[0].text, HINT_TEXT)
  assert.match(HINT_TEXT, /mk_recall/)
  const out2 = await fn({ messages, turn: 4, signal: undefined }, async () => decision)
  assert.equal(out2.messages.length, 1, 'same turn is not reminded twice')
})

test('hint mode skips injected-only messages', async () => {
  const ctx = fakeCtx()
  attachRecallHint(ctx, {})
  const messages = [{ id: 'x', role: 'user', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'system reminder' }] }]
  const out = await ctx.handlers[0].fn({ messages, turn: 1 }, async () => ({ messages }))
  assert.equal(out.messages.length, 1)
})

test('config defaults to auto and accepts hint', () => {
  assert.equal(resolveConfig({}).autoInject.mode, 'auto')
  assert.equal(resolveConfig({ autoInject: { mode: 'hint' } }).autoInject.mode, 'hint')
  assert.equal(resolveConfig({ autoInject: { mode: 'nope' } }).autoInject.mode, 'auto')
})
