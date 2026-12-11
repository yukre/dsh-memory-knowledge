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
  assert.deepEqual(fakeEngine.last, { query: '平台版折扣', limit: 5 })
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

test('queryOf drops spoken filler and carries domain words from earlier hits', async () => {
  const { keywords, domainWords, queryOf } = await import('../lib/auto-inject.js')
  // The raw sentence made 「策略」 pull five unrelated RLS items into the
  // response; the domain words must disambiguate it.
  assert.deepEqual(keywords('不是，之前有定一个策略的'), ['策略'])
  const prev = { items: [
    { title: '判持仓要用脚本做三源交叉验证' },
    { title: '清仓标的要跟踪卖点' },
    { title: '持仓变动要单独关注' },
  ] }
  const domain = domainWords(prev)
  assert.ok(domain.includes('判持仓'))
  assert.ok(domain.includes('跟踪卖点'))
  assert.ok(!domain.some(w => w === '用脚本做'), 'no meaningless fixed-size fragments')
  const query = queryOf('不是，之前有定一个策略的', domain)
  assert.match(query, /策略/)
  assert.match(query, /判持仓/, 'a lone ambiguous pointer gets two domain words')
  assert.ok(query.length <= 240)
  // Domain words must NOT dominate an ordinary turn, otherwise the same five
  // items come back every turn regardless of the question.
  assert.equal(queryOf('实际测试跑下看看', domain), '实际测试跑下')
  assert.equal(queryOf('V1 止盈策略的口径是什么', domain), 'V1 止盈策略 口径是')
  assert.equal(queryOf('嗯 好的 收到', []), '', 'a turn with no informative words yields no query')
})

test('auto-inject feeds the next turn with domain words', async () => {
  const ctx = fakeCtx()
  const queries = []
  const engine = { recall: async (args) => { queries.push(args.query); return { kind: 'hits', items: HITS } } }
  attachAutoInject(ctx, { engine: () => engine, config: { autoInject: { enabled: true } }, warn: () => {} })
  const fn = ctx.handlers[0].fn
  const mk = (text, turn) => [
    { messages: [{ id: `u${turn}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }], turn },
    async () => ({ messages: [] }),
  ]
  await fn(...mk('持仓变动要单独关注', 1))
  await fn(...mk('不是，之前有定一个策略的', 2))
  assert.equal(queries.length, 2)
  assert.match(queries[1], /平台版折后算法|折后|单价/, 'the second query carries words learned from the first hit')
})
