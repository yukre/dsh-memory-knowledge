/**
 * Pure building blocks: item format, fingerprint, diff, search, config.
 * These run under plain Node (no DSH host needed).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  newId, isId, normalize, fingerprint, parseItem, composeItem, stampId, composeSkill, slugify,
} from '../lib/item.js'
import { myers, inlineDiff, renderDiff } from '../lib/diff.js'
import { tokenize, jaccard, SearchIndex, stripQuestionWords } from '../lib/search.js'
import { resolveConfig } from '../lib/config.js'

test('ids have the expected grammar and are distinct', () => {
  const ids = new Set(Array.from({ length: 2000 }, () => newId()))
  assert.equal(ids.size, 2000)
  for (const id of ids) assert.ok(isId(id), id)
  assert.equal(isId('mk_short'), false)
  assert.equal(isId('MK_ABCDEFGHIJ'), false)
})

test('fingerprint ignores trailing whitespace and newline style, not content', () => {
  assert.equal(fingerprint('a\r\nb  \n\n'), fingerprint('a\nb'))
  assert.notEqual(fingerprint('a\nb'), fingerprint('a\nc'))
  assert.equal(normalize('x \t\ny\n\n\n'), 'x\ny')
})

test('the identity line sits at the end and is excluded from the fingerprint', () => {
  const id = newId()
  const text = composeItem({ id, title: '按量计费的 CU 换算口径', when: '客户询价时', body: '结论：…\n\n为什么：…' })
  const lines = text.trimEnd().split('\n')
  assert.match(lines.at(-1), /^<!-- dmk:id=mk_[a-z0-9]{10} -->$/)
  assert.equal(lines[0], '# 按量计费的 CU 换算口径')
  assert.equal(lines[1], '> 何时用：客户询价时')
  const parsed = parseItem(text)
  assert.equal(parsed.id, id)
  assert.equal(parsed.title, '按量计费的 CU 换算口径')
  assert.equal(parsed.when, '客户询价时')
  // Same body with the id line removed has the same fingerprint.
  assert.equal(parseItem(text.replace(/<!--.*-->\n?/, '')).fingerprint, parsed.fingerprint)
})

test('restamping keeps the body byte-identical and finds merged ids', () => {
  const id = newId()
  const body = '# 标题\n> 何时用：x\n\n正文第一行\n正文第二行'
  const stamped = stampId(body, id)
  assert.equal(parseItem(stamped).fingerprint, parseItem(body).fingerprint)
  const merged = `${stamped}\n更多内容\n<!-- dmk:id=${newId()} -->\n`
  const parsed = parseItem(merged)
  assert.equal(parsed.ids.length, 2)
  assert.equal(parsed.id, id)
})

test('skills carry the id in frontmatter metadata, never at the head', () => {
  const id = newId()
  const text = composeSkill({ id, name: 'publish-dsh-plugin', description: '发布 "DSH" 插件到市场', whenToUse: '要发布插件时', body: '1. 检查\n2. 提交' })
  assert.ok(text.startsWith('---\nname: publish-dsh-plugin\n'))
  const parsed = parseItem(text, 'skill')
  assert.equal(parsed.id, id)
  assert.equal(parsed.title, 'publish-dsh-plugin')
  assert.equal(parsed.when, '要发布插件时')
  assert.ok(!text.includes('"DSH"'), 'double quotes inside values are neutralized')
})

test('slugify keeps CJK, strips path characters, caps length', () => {
  assert.equal(slugify('按量计费/CU:换算?'), '按量计费-CU-换算')
  assert.equal(slugify('   '), 'untitled')
  assert.ok([...slugify('长'.repeat(200))].length <= 60)
})

test('myers produces a minimal script that rebuilds both sides', () => {
  const a = 'ABCABBA'.split('')
  const b = 'CBABAC'.split('')
  const ops = myers(a, b)
  assert.deepEqual(ops.filter(o => o.op !== '+').map(o => o.value), a)
  assert.deepEqual(ops.filter(o => o.op !== '-').map(o => o.value), b)
  assert.equal(ops.filter(o => o.op !== '=').length, 5)
})

test('inline diff marks only the changed characters of a Chinese line', () => {
  assert.equal(inlineDiff('套餐价格是每月 19 元', '套餐价格是每月 29 元'), '套餐价格是每月 [-1-]{+2+}9 元')
})

test('renderDiff pairs changed lines, keeps context, flags rewrites', () => {
  const before = ['标题', '甲', '乙', '丙', '丁', '戊', '己'].join('\n')
  const after = ['标题', '甲', '乙改', '丙', '丁', '戊', '己', '庚'].join('\n')
  const out = renderDiff(before, after, { context: 1 })
  assert.equal(out.changed, true)
  assert.match(out.text, /~ 乙\{\+改\+\}/)
  assert.match(out.text, /\+ 庚/)
  assert.equal(renderDiff('same', 'same').changed, false)
  assert.equal(renderDiff('a', 'b'.repeat(5000), { maxChars: 100 }).rewrite, true)
})

test('tokenizer splits CJK into bigrams and keeps Latin words', () => {
  assert.deepEqual(tokenize('CU换算'), ['cu', '换算'])
  assert.deepEqual(tokenize('按量计费'), ['按量', '量计', '计费'])
  assert.deepEqual(tokenize('价'), ['价'])
  assert.deepEqual(tokenize('DSH plugin v2'), ['dsh', 'plugin', 'v2'])
})

test('jaccard is symmetric and bounded', () => {
  assert.equal(jaccard('按量计费', '按量计费'), 1)
  assert.equal(jaccard('', 'x'), 0)
  const s = jaccard('CloudBase 按量计费口径', '按量计费的 CU 换算')
  assert.ok(s > 0 && s < 1)
  assert.equal(s, jaccard('按量计费的 CU 换算', 'CloudBase 按量计费口径'))
})

test('BM25 ranks title matches above body mentions', () => {
  const index = new SearchIndex()
  index.put('a', { title: '按量计费的 CU 换算口径', when: '客户询价', area: 'cloudbase', body: '……' })
  index.put('b', { title: '周报模板', when: '写周报', area: 'cloudbase', body: '偶尔提到按量计费' })
  index.put('c', { title: '无关', when: '', area: 'finance', body: '股票' })
  const hits = index.search('按量计费怎么算', { limit: 3 })
  assert.equal(hits[0].id, 'a')
  assert.ok(hits.some(h => h.id === 'b'))
  assert.ok(!hits.some(h => h.id === 'c'))
  index.remove('a')
  assert.equal(index.search('按量计费')[0].id, 'b')
  assert.equal(index.size, 2)
})

test('config fills defaults and rejects dangerous values', () => {
  const warnings = []
  const cfg = resolveConfig({ injectTag: 'x"><script', curator: { time: '25:00', maxCharsPerRun: 0 }, memoryRoot: 'relative/path' }, w => warnings.push(w))
  assert.equal(cfg.injectTag, 'dmk')
  assert.equal(cfg.curator.time, '00:30')
  assert.equal(cfg.curator.maxCharsPerRun, 120000)
  assert.ok(cfg.root.endsWith('memory-knowledge'))
  assert.ok(cfg.library.endsWith('memory-knowledge/library'))
  assert.ok(warnings.length >= 3)
  assert.equal(resolveConfig({ injectTag: 'kb_mem' }).injectTag, 'kb_mem')
})

test('search: question framing does not outrank the subject', () => {
  const index = new SearchIndex()
  const add = (id, title) => index.put(id, { title, when: '', area: '', body: '' })
  add('weekly-1', '周报收录门槛：只收 P0/P1')
  add('weekly-2', '周报收入：只写一个总值折后实收')
  add('writing-1', '怎么写技术文档：让 Agent 越来越懂你')
  add('writing-2', '怎么写周报的模板与禁忌')
  add('other-1', '完全无关的条目')

  // Without stripping, 「怎么写」 carries more IDF than 周报 and retrieves the
  // writing note. With it, the subject decides.
  const hits = index.search('周报怎么写', { limit: 3 })
  assert.ok(hits.length >= 2)
  assert.match(hits[0].id, /^weekly-/, `expected 周报 entries first, got ${hits[0].id}`)

  assert.equal(stripQuestionWords('周报怎么写'), '周报')
  assert.equal(stripQuestionWords('记忆插件怎么用'), '记忆插件 用')
  // A query made only of question words has to survive untouched.
  assert.equal(stripQuestionWords('为什么'), '为什么')
  assert.equal(stripQuestionWords('？'), '？')
})

test('the snapshot tells the agent to recall whenever past conclusions might apply', async () => {
  const { snapshotText } = await import('../lib/prompt.js')
  const text = snapshotText({ tag: 'dmk', root: '/r', areas: [], preferences: [], directoryMaxChars: 400, profileMaxChars: 600, subagent: false })
  // The trigger used to be a closed list (客户/产品/项目/人名), so a question about
  // a reporting rule or a calculation method — no proper noun in it — never
  // prompted a lookup. The list is now examples of a broader rule.
  // Running experiment (2026-11-30): the trigger is not a judgement at all.
  // Every round looks. The earlier wording asked the agent to decide whether a
  // question 「可能涉及过往结论」 — a call it cannot make, since it does not know
  // what the library holds — and every miss found so far came from that call
  // going the wrong way.
  assert.match(text, /每一轮都查，没有例外/, 'looking is unconditional')
  assert.match(text, /不做「要不要查」的判断/, 'judging whether to look is itself the failure mode')
  assert.match(text, /检索词/, 'says how to pick the query terms')
  assert.match(text, /没命中就换同义词/, 'a miss is retried with a different wording')
  // The write instructions (mk_remember) live in the main-session-only tail:
  // putting them in the shared head leaked them into sub-agent snapshots.
  assert.match(text, /闭环/, 'closes the loop after a hit')
  assert.match(text, /mk_feedback\(confirm\)/, 'a useful memory is marked as such')
  // The six-scenario list said 「每一轮」 six more ways and cost 117 characters;
  // the exemption list is gone because 「纯公开知识不用查」 is exactly the
  // judgement that let a local rule be missed.
  assert.doesNotMatch(text, /纯公开知识、纯操作指令/, 'no exemption list')
  assert.doesNotMatch(text, /每一轮包括：/, 'no redundant scenario list')
})

test('an evidence quote matches whether or not it carries Markdown emphasis', async () => {
  const { checkEvidence } = await import('../lib/gate.js')
  // The 2026-11-25 run was rejected three times with EVIDENCE_NOT_FOUND because
  // the session said 「**结论**：先定止损」 and the curator quoted 「结论：先定止损」
  // (or the reverse). The words match; the asterisks are formatting.
  const lookup = {
    sessionText: async () => ({ text: '我的看法：**结论**：先定止损，再谈仓位', role: 'user', time: 1 }),
    fileLines: async () => ['`止损` 要在 __买入前__ 定好'],
  }
  await checkEvidence([{ kind: 'session', sessionId: 's', seq: 1, quote: '结论：先定止损' }], lookup)
  await checkEvidence([{ kind: 'session', sessionId: 's', seq: 1, quote: '**结论**：先定止损' }], lookup)
  await checkEvidence([{ kind: 'file', path: '/p', line: 1, quote: '止损要在买入前定好' }], lookup)
  // A quote that is not there is still refused.
  await assert.rejects(checkEvidence([{ kind: 'session', sessionId: 's', seq: 1, quote: '结论：先加仓' }], lookup),
    error => error.code === 'EVIDENCE_NOT_FOUND')
})

test('looking up a missing id returns nothing instead of throwing', async () => {
  const { openGraph } = await import('../lib/graph.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-graph-'))
  const graph = await openGraph(join(dir, 'g.sqlite'))
  // Changelog records for tasks and imports carry no `item`; relation targets and
  // user-supplied ids can be absent too. SQLite refuses to bind undefined, so any
  // reader that passed one through crashed instead of treating it as "no item".
  for (const missing of [undefined, null, '', 42]) {
    assert.equal(graph.item(missing), undefined, `item(${String(missing)})`)
    assert.doesNotThrow(() => graph.canonical(missing))
  }
  graph.close(); rmSync(dir, { recursive: true, force: true })
})

test('the curator is asked to review where a stored rule would have saved the turn', async () => {
  const { curatorProtocol } = await import('../lib/prompt.js')
  const text = curatorProtocol({ extra: '' })
  // The run already ends with a summary of what it wrote. The person also wants
  // to know where the library would have helped and was not consulted: that is
  // the only signal that says whether the memory is earning its keep.
  assert.match(text, /记忆该用没用的地方/, 'the review is a required part of the summary')
  assert.match(text, /只列漏用，不列用对的/, 'only misses, by explicit request')
  for (const shape of ['别的会话里已经有结论', '库里已经有一条规则写着同样的话', '按之前的来', '走了弯路']) {
    assert.ok(text.includes(shape), `names the shape of a miss: ${shape}`)
  }
  assert.match(text, /最多 5 条/, 'bounded, so the report stays actionable')
  assert.match(text, /漏了：\[条目 id\]/, 'each miss names the item it should have used')
  assert.match(text, /把握：高 \/ 中/, 'each miss states its own confidence')
  assert.match(text, /不要凑数/, 'an empty result is stated, not padded')
})

test('the miss review must verify each item before writing it down', async () => {
  const { curatorProtocol } = await import('../lib/prompt.js')
  const text = curatorProtocol({ extra: '' })
  // The first run of this review produced one entry that named a real id but a
  // claim that item did not make, and another that was created after the
  // conversation it claimed to have missed. Both read as plausible; neither was
  // checkable by the person reading the summary.
  // These used to be prose instructions the curator could ignore; a 2026-12-03
  // report cited `mk_oea5tizx`, which does not exist. The check is now a
  // structured tool call that validates against the library.
  assert.match(text, /写之前必须先调一次/)
  assert.match(text, /mk_finish/)
  assert.match(text, /先用 「mk_recall\(\{id\}\)」 查到确切 id/, 'the item must actually be fetched')
  assert.match(text, /标题原样抄/, 'its real title, not a paraphrase')
  assert.match(text, /创建于那次对话之前/, 'an item created later cannot have been missed')
  assert.match(text, /一条只报一条/, 'no 「xx 相关的几条」')
  assert.match(text, /不通过会返回错误码/, 'the tool rejects a bad report')
})

test('the curator is told to keep its reasoning out of the final reply', async () => {
  const { curatorProtocol } = await import('../lib/prompt.js')
  const text = curatorProtocol({ extra: '' })
  // Three nightly runs ended with 14k-character replies full of English
  // drafting ("Now I need to write the final summary..."). The protocol said
  // 「用中文写两段」 but never said the drafting itself must not be emitted.
  assert.match(text, /只在最后一条回复里写两段中文/)
  assert.match(text, /禁止把推理过程、英文草稿/)
  for (const marker of ['Now I need to', 'Let me', 'The user asks']) {
    assert.ok(text.includes(marker), `names a real leaked phrase: ${marker}`)
  }
})

test('mk_finish rejects a fabricated id, a mismatched title and a too-late memory', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-finish-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  // The time check resolves the real turn from the session log; give the test
  // a query that returns one, so a valid report can pass at all.
  const spokeAt = Date.now() + 3 * 86400000  // writeItem stamps created_at = now, so the turn must be later
  const engine = new Engine(store, { sessionQuery: () => ({ readSession: async () => ({ events: [{ seq: 1, time: spokeAt }] }) }) })

  // A real item, created before the conversation we will cite.
  const note = join(dir, 'n.md'); writeFileSync(note, '一条足够长的依据原话用于校验\n')
  const id = store.freshId()
  store.writeItem({
    id, path: join(dir, 'library/_short/cloudbase/腾讯文档三套行号基准差-1.md'),
    pool: 'short', area: 'cloudbase', kind: 'method', status: 'active',
    title: '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对',
    whenuse: '写表前', fingerprint: 'x', machine_fingerprint: 'x',
    created_at: Date.now() - 5 * 86400000, updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title: '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对', when: '写表前',
       body: '**结论**：三套行号基准差 1\n\n**为什么**：实测\n\n**边界**：腾讯文档\n' })

  const base = { session: 'any-session', seq: 1, what: '删行', why: '省 6 轮', confidence: '高' }

  // 1. An id that does not exist — the exact 2026-12-03 failure.
  await assert.rejects(() => engine.finish({ misses: [{ ...base, id: 'mk_oea5tizx', title: 'bundle 层插件若在 apply 里同步取服' }] }),
    /REPORT_BAD_ID/)

  // 2. A real id attached to a claim that item never made.
  await assert.rejects(() => engine.finish({ misses: [{ ...base, id, title: '漏斗只能是最后状态快照，算不出转化率' }] }),
    /REPORT_TITLE_MISMATCH/)

  // 3. The real title passes, and the report is stored for the settings page.
  const ok = await engine.finish({ misses: [{ ...base, id, title: '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对' }] })
  assert.equal(ok.ok, true)
  assert.equal(ok.count, 1)
  assert.equal(ok.report.missed[0].id, id)
  assert.equal(store.graph.get('lastMissReport').missed.length, 1)

  // 4. Empty list is legal (no misses this run).
  const none = await engine.finish({ misses: [] })
  assert.equal(none.count, 0)

  // 5. More than five is refused.
  await assert.rejects(() => engine.finish({ misses: Array.from({ length: 6 }, () => ({ ...base, id, title: '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对' })) }),
    /REPORT_TOO_LONG/)

  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('mk_finish is registered and the protocol requires it before the final summary', async () => {
  const { CURATOR_TOOLS } = await import('../lib/tools.js')
  const { curatorProtocol } = await import('../lib/prompt.js')
  assert.ok(CURATOR_TOOLS.includes('mk_finish'), 'the curator can call it')
  const text = curatorProtocol({ extra: '' })
  assert.match(text, /写之前必须先调一次/)
  assert.match(text, /mk_finish/)
  assert.match(text, /misses: \[\]/, 'an empty report is stated explicitly')
  assert.match(text, /本次整理刚写入的/, 'same-run items are named as excluded')
})

test('a search hit shows the whole conclusion, not a 400-character hard cut', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-snippet-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const add = async (title, body) => {
    const id = store.freshId()
    store.writeItem({
      id, path: join(dir, `library/_short/x/${id}.md`), pool: 'short', area: 'x',
      kind: 'fact', status: 'active', title, whenuse: 'x', fingerprint: 'x',
      machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
      human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
    }, { title, when: 'x', body })
    return (await engine.recall({ query: title, limit: 1 })).items[0].snippet
  }

  // The reasoning used to ride along inside the 400-char window and pushed the
  // end of the conclusion out of the snippet.
  const snip = await add('结论完整条目',
    '**结论**：这句结论必须完整说完，不能被截断。\n\n**为什么**：这段是推理过程，首轮检索不需要。\n\n**边界**：这里写适用前提。')
  assert.ok(snip.includes('必须完整说完，不能被截断'), 'the conclusion is not cut mid-sentence')
  assert.ok(!snip.includes('为什么'), 'the reasoning is left for mk_recall({id})')
  assert.ok(!snip.includes('…'), 'no ellipsis from a hard cut')

  // A conclusion may span paragraphs; only a new bold section ends it.
  const multi = await add('多段结论条目',
    '**结论**：第一句。\n\n第二段也是结论的一部分。\n\n**为什么**：推理。')
  assert.ok(multi.includes('第二段也是结论的一部分'))

  // Early hand-written items without the marker: first paragraph, still whole.
  const old = await add('老条目无标记', '这是最早手工写的一段话。\n\n第二段不该出现。')
  assert.equal(old, '这是最早手工写的一段话。')

  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('skill-suspect shows the conclusion, not the first 1200 characters of body', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-suspect-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const id = store.freshId()
  store.writeItem({
    id, path: join(dir, 'library/_short/x/a.md'), pool: 'short', area: 'x',
    kind: 'method', status: 'active', title: '说人话写作规则', whenuse: '写文案时',
    fingerprint: 'x', machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title: '说人话写作规则', when: '写文案时',
       body: '**结论**：技术文案要主语清楚、陈述句、术语准确。\n\n**为什么**：' + '这段推理很长，讲了多少次返工和人工复原，判断重复时不需要。'.repeat(40) + '\n\n**边界**：架构图、方案说明。\n' })
  // Stub a skill index so a suspect is produced.
  engine.skillCache = new Map([['', { at: Date.now(), skills: [{ name: '说人话', description: '技术文案要主语清楚、陈述句、术语准确', body: '技术文案要主语清楚、陈述句、术语准确' }] }]])
  const suspects = engine.suspectSkills(5)
  const hit = suspects.find(s => s.ref === id)
  assert.ok(hit, 'a skill duplicate is reported')
  assert.ok(!hit.text.includes('**为什么**'), 'the reasoning is not shown')
  assert.ok(hit.text.includes('技术文案要主语清楚'), 'the conclusion is shown')
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('mk_finish cannot be bypassed by an unresolvable turn or a borrowed title prefix', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-finish-guard-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const id = store.freshId()
  const realTitle = '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对'
  store.writeItem({
    id, path: join(dir, 'library/_short/x/a.md'), pool: 'short', area: 'x',
    kind: 'method', status: 'active', title: realTitle, whenuse: '写表前',
    fingerprint: 'x', machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title: realTitle, when: '写表前', body: '**结论**：三套行号基准差 1\n\n**为什么**：实测\n\n**边界**：腾讯文档\n' })

  const spokeAt = Date.now() + 86400000
  const engine = new Engine(store, { sessionQuery: () => ({ readSession: async () => ({ events: [{ seq: 7, time: spokeAt }] }) }) })
  const base = { id, session: 'any', seq: 7, what: '删行', why: '省 6 轮', confidence: '高' }

  // A session/seq that cannot be resolved used to silently skip the time
  // check, so a made-up turn could smuggle a memory created after the chat.
  const noQuery = new Engine(store, {})
  await assert.rejects(() => noQuery.finish({ misses: [{ ...base, title: realTitle }] }), /REPORT_BAD_TURN/)
  await assert.rejects(() => engine.finish({ misses: [{ ...base, seq: 999, title: realTitle }] }), /REPORT_BAD_TURN/)

  // Quoting just the first eight characters of the real title used to pass via
  // a prefix escape hatch even when the rest was fabricated.
  const borrowed = realTitle.slice(0, 8) + '完全无关的另外一堆说法'.repeat(6)
  await assert.rejects(() => engine.finish({ misses: [{ ...base, title: borrowed }] }), /REPORT_TITLE_MISMATCH/)

  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('mk_finish refuses the same item reported twice', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-finish-dup-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const id = store.freshId()
  const title = '腾讯文档三套行号基准差 1：跨接口写值前必须只读核对'
  store.writeItem({
    id, path: join(dir, 'library/_short/x/a.md'), pool: 'short', area: 'x',
    kind: 'method', status: 'active', title, whenuse: '写表前', fingerprint: 'x',
    machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title, when: '写表前', body: '**结论**：三套行号基准差 1\n\n**为什么**：实测\n\n**边界**：腾讯文档\n' })
  const engine = new Engine(store, { sessionQuery: () => ({ readSession: async () => ({ events: [{ seq: 1, time: Date.now() + 86400000 }] }) }) })
  const entry = { id, title, session: 'any', seq: 1, what: '删行', why: '省 6 轮', confidence: '高' }
  await assert.rejects(() => engine.finish({ misses: [entry, entry] }), /REPORT_DUPLICATE/)
  // A missing id still reports the more useful error, not a duplicate.
  await assert.rejects(() => engine.finish({ misses: [{ ...entry, id: undefined }, { ...entry, id: undefined }] }), /REPORT_BAD_ID/)
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('mk_finish refuses items written by the same curation run', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-samerun-'))
  let clock = Date.now()
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => clock })
  await store.open()
  const engine = new Engine(store, { sessionQuery: () => ({ readSession: async () => ({ events: [{ seq: 7, time: clock + 86400000 }] }) }) })

  // An old item, written well before the run started.
  clock = Date.now() - 5 * 86400000
  const mk = title => {
    const id = store.freshId()
    store.writeItem({
      id, path: join(dir, `library/_short/x/${id}.md`), pool: 'short', area: 'x',
      kind: 'method', status: 'active', title, whenuse: 'x', fingerprint: 'x',
      machine_fingerprint: 'x', created_at: clock, updated_at: clock,
      human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
    }, { title, when: 'x', body: '**结论**：某结论\n\n**为什么**：实测\n\n**边界**：x\n' })
    return id
  }
  const old = mk('旧条目：方案页副句要短引导')
  const entry = id => ({ id, title: id === old ? '旧条目：方案页副句要短引导' : '本轮新写的条目',
    session: 'any', seq: 7, what: '改文案', why: '省 3 轮', confidence: '高' })

  clock = Date.now()
  engine.beginRun()                    // runStartedAtForReport = now
  const fresh = mk('本轮新写的条目')     // created_at >= runStart

  await assert.rejects(() => engine.finish({ misses: [entry(fresh)] }), /REPORT_SAME_RUN/)
  // The old item is unaffected and passes normally.
  const ok = await engine.finish({ misses: [entry(old)] })
  assert.equal(ok.count, 1)
  assert.equal(ok.report.missed[0].id, old)

  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('search results carry only a hint of related items, not the full list', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-lean-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const add = title => {
    const id = store.freshId()
    store.writeItem({
      id, path: join(dir, `library/_short/x/${id}.md`), pool: 'short', area: 'x',
      kind: 'fact', status: 'active', title, whenuse: 'x', fingerprint: 'x',
      machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
      human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
    }, { title, when: 'x', body: '**结论**：某结论\n\n**为什么**：实测\n\n**边界**：x\n' })
    return id
  }
  const main = add('主条目')
  const rels = [add('关联一'), add('关联二'), add('关联三')]
  for (const r of rels) store.graph.addEdge({ from: main, to: r, type: "related", by: "test" }, Date.now())
  const hits = await engine.recall({ query: '主条目' })
  const hit = hits.items.find(i => i.id === main)
  assert.ok(hit, 'the item is found')
  assert.ok(hit.related.length <= 2, 'at most two related ids as a hint')
  for (const rel of hit.related) {
    assert.equal(typeof rel.id, 'string')
    assert.equal(rel.title, undefined, 'no titles in the search response')
    assert.equal(rel.type, undefined, 'no types in the search response')
  }
  // Opening the item still gives the full related list for those who need it.
  const full = await engine.recall({ id: main })
  assert.ok(full.related.length >= 3, 'mk_recall({id}) still returns the full picture')
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('the settings page exposes the auto-inject switch in status and config patch', async () => {
  const { publicConfig, mergeConfig } = await import('../lib/index.js')
  const { resolveConfig, DEFAULTS } = await import('../lib/config.js')
  const cfg = resolveConfig({})
  assert.deepEqual(publicConfig(cfg).autoInject, DEFAULTS.autoInject, 'status carries the switch')
  const patched = mergeConfig({}, { autoInject: { enabled: false, limit: 3 } })
  assert.equal(resolveConfig(patched).autoInject.enabled, false, 'a saved patch turns it off')
})

test('auto-inject and the snapshot section are mutually exclusive', async () => {
  const { resolveConfig } = await import('../lib/config.js')
  const { attachAutoInject } = await import('../lib/auto-inject.js')
  // The settings page and index.js both branch on this one flag.
  const on = resolveConfig({ autoInject: { enabled: true } })
  assert.equal(on.autoInject.enabled, true)
  let registered = 0
  attachAutoInject({ on: () => { registered++; return () => {} } }, { engine: () => undefined, config: on, warn: () => {} })
  assert.equal(registered, 1, 'the pre-step listener is attached')
  const off = resolveConfig({ autoInject: { enabled: false } })
  const ctx2 = { on: () => { registered++; return () => {} } }
  attachAutoInject(ctx2, { engine: () => undefined, config: off, warn: () => {} })
  assert.equal(registered, 1, 'nothing is attached when the switch is off')
})

test('the settings page client actually renders and saves the auto-inject switch', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(src, /t\('autoInject'\)/, 'the checkbox is rendered')
  assert.match(src, /autoInject: \{ enabled: !!form\.autoInject/, 'the saved patch carries the switch')
  assert.match(src, /hintMark\(t\('autoInjectHint'\)\)/, 'the mode explanation is shown')
})

test('a long or reasoning-bearing conclusion warns without being refused', async () => {
  const { claimWarnings, LONG_CLAIM_CHARS } = await import('../lib/gate.js')
  // Warnings never throw, so a legitimately long conclusion (a list of rules,
  // a multi-step procedure) still gets written.
  const long = '这是一条很长的结论。'.repeat(40)
  const w = claimWarnings({ claim: long })
  assert.equal(w.length, 1)
  assert.match(w[0], new RegExp(`超过 ${LONG_CLAIM_CHARS} 字`))
  assert.match(w[0], /保留即可/, 'the warning says a long conclusion is allowed')
  assert.deepEqual(claimWarnings({ claim: '短结论。' }), [])
  assert.deepEqual(claimWarnings({ claim: '' }), [])
  const reasoning = claimWarnings({ claim: '口径是 X。用户原话：按 Y 算。' })
  assert.equal(reasoning.length, 1)
  assert.match(reasoning[0], /为什么/)
  // 「因为」「实测」 are part of many healthy conclusions; they must not warn.
  assert.deepEqual(claimWarnings({ claim: '选 X 而非 Y，因为 Z 的限制；正式引用前建议实测确认。' }), [])

  // And the write still succeeds, carrying the warning along.
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-warn-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  writeFileSync(join(dir, 'src.md'), '这是一条超过阈值的结论。\n')
  const result = await engine.write({
    op: 'add', kind: 'fact', confirmedBy: 'verified', validity: 'long-term',
    claim: '这是一条超过阈值的结论。'.repeat(30),
    why: '实测过程中反复验证了这一点，所以结论成立。',
    scope: '适用于同类场景',
    when: '下次遇到这类问题时',
    area: 'x', title: '长结论测试条目',
    evidence: [{ kind: 'file', path: join(dir, 'src.md'), line: 1, quote: '这是一条超过阈值的结论。' }],
  }, { via: 'curator', actor: 'curator' })
  assert.equal(result.ok, true, 'the write is not refused')
  assert.ok(Array.isArray(result.warnings) && result.warnings.length > 0, 'the warning rides along')
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('a curator search omits cite lines; a daytime search keeps them', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-lean2-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const id = store.freshId()
  store.writeItem({
    id, path: join(dir, 'library/_short/x/a.md'), pool: 'short', area: 'x',
    kind: 'fact', status: 'active', title: '平台版折后算法', whenuse: '算价时',
    fingerprint: 'x', machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title: '平台版折后算法', when: '算价时', body: '**结论**：折后 = 10000 × 折扣\n\n**为什么**：实测\n\n**边界**：x\n' })

  const full = await engine.recall({ query: '平台版折后算法' })
  assert.ok(typeof full.items[0].cite === 'string' && full.items[0].cite.includes('参考：'), 'daytime keeps the cite line')
  const lean = await engine.recall({ query: '平台版折后算法', lean: true })
  assert.equal(lean.items[0].cite, undefined, 'the curator gets no cite line')
  assert.equal(lean.items[0].id, id, 'everything else is identical')
  assert.equal(lean.items[0].title, full.items[0].title)
  assert.equal(lean.items[0].snippet, full.items[0].snippet)
  // Opening by id still returns the cite line for whoever needs it.
  const opened = await engine.recall({ id })
  assert.ok(opened.cite.includes('参考：'))
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('an unexpanded short mark still votes when the curator reads the session', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-markvote-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const id = store.freshId()
  store.writeItem({
    id, path: join(dir, 'library/_short/x/a.md'), pool: 'short', area: 'x',
    kind: 'fact', status: 'active', title: '平台版折后算法', whenuse: '算价时',
    fingerprint: 'x', machine_fingerprint: 'x', created_at: Date.now(), updated_at: Date.now(),
    human_at: null, source_sessions: [], confirmed: false, last_loaded: null,
  }, { title: '平台版折后算法', when: '算价时', body: '**结论**：折后 = 10000 × 折扣\n\n**为什么**：实测\n\n**边界**：x\n' })

  const { citedIds } = await import('../lib/digest.js')
  assert.deepEqual(citedIds('参考：[mk_xxxxxxxxxx] 标题'), ['mk_xxxxxxxxxx'])
  assert.deepEqual(citedIds('参考：[标题](</abs/a.md>)'), [], 'a full line is not a short mark')
  // The vote path resolves an id without needing any path.
  const row = engine.graph.item(id)
  assert.equal(row.id, id)
  engine.graph.addUse({ itemId: id, sessionId: 's1', seq: 1 }, Date.now())
  assert.equal(engine.graph.uses(id).length, 1, 'an id-only citation votes')
  store.close(); rmSync(dir, { recursive: true, force: true })
})


test('a short-term item is not ranked below a long-term one; only a dispute lowers the score', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-rank-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const add = (pool, title, status = 'active') => {
    const id = store.freshId()
    store.writeItem({
      id, path: join(dir, `library/${pool === 'short' ? '_short' : pool}/x/${id}.md`), pool, area: 'x',
      kind: 'fact', status, title, whenuse: 'x', fingerprint: id, machine_fingerprint: id,
      created_at: Date.now(), updated_at: Date.now(), human_at: null,
      source_sessions: [], confirmed: false, last_loaded: null,
    }, { title, when: 'x', body: `**结论**：${title}\n\n**为什么**：实测\n\n**边界**：x\n` })
    return id
  }
  // Same words, one in each pool: the pool must not decide the order.
  const long = add('long', '平台版折扣计算规则')
  const short = add('short', '平台版折扣计算规则')
  const hits = await engine.recall({ query: '平台版折扣计算规则', limit: 5 })
  const order = hits.items.map(i => i.id)
  assert.ok(order.includes(long) && order.includes(short), 'both pools are reachable')
  const li = order.indexOf(long), si = order.indexOf(short)
  assert.ok(Math.abs(li - si) <= 1, 'equal relevance ranks them together, neither is pushed down by pool')

  // A live conflict is a different signal and still lowers the score.
  const disputed = add('short', '平台版折扣计算规则', 'disputed')
  const withConflict = await engine.recall({ query: '平台版折扣计算规则', limit: 5 })
  const di = withConflict.items.findIndex(i => i.id === disputed)
  assert.ok(di === -1 || di > Math.min(li, si), 'a disputed item ranks below an undisputed one')
  store.close(); rmSync(dir, { recursive: true, force: true })
})

test('recall never hands the model a retired neighbour', async () => {
  const { Store } = await import('../lib/store.js')
  const { Engine } = await import('../lib/engine.js')
  const { resolveConfig } = await import('../lib/config.js')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'mk-rel-'))
  const store = new Store(resolveConfig({ memoryRoot: dir }), { now: () => Date.now() })
  await store.open()
  const engine = new Engine(store, {})
  const add = (id, title) => {
    store.writeItem({
      id, path: join(dir, `library/_short/x/${id}.md`), pool: 'short', area: 'x', kind: 'fact',
      status: 'active', title, whenuse: 'x', fingerprint: id, machine_fingerprint: id,
      created_at: Date.now(), updated_at: Date.now(), human_at: null,
      source_sessions: [], confirmed: false, last_loaded: null,
    }, { title, when: 'x', body: `**结论**：${title}\n\n**为什么**：实测\n\n**边界**：x\n` })
    return id
  }
  const kept = add('mk_keep000001', '保留的那条')
  const folded = add('mk_fold000002', '被合并掉的那条')
  const live = add('mk_live000003', '另一条活着的')
  store.graph.addEdge({ from: kept, to: folded, type: 'refines', by: 'curator' }, Date.now())
  store.graph.addEdge({ from: kept, to: live, type: 'related', by: 'curator' }, Date.now())
  // Retiring does not end the edge — that is exactly the case this guards.
  store.graph.patchItem(folded, { status: 'retired', pool: 'retired' })

  const hit = await engine.recall({ query: '保留的那条', limit: 3 })
  const found = hit.items.find(i => i.id === kept)
  assert.ok(found, 'the kept entry is found')
  assert.deepEqual(found.related, [{ id: live }], 'search hits list only live neighbours')

  const opened = await engine.recall({ id: kept })
  assert.deepEqual(opened.related.map(r => r.id), [live], 'opening by id lists only live neighbours')
  // The curator still sees the whole picture, retired half included.
  assert.deepEqual(engine.related(kept).map(r => r.id).sort(), [folded, live].sort(), 'related() stays unfiltered for curation')
  store.close(); rmSync(dir, { recursive: true, force: true })
})
