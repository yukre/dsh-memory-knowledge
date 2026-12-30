/**
 * Expand short citation marks into full reference lines.
 *
 * A search response used to carry a full cite line per hit — an absolute path
 * plus provenance — which was 31% of the response while only some hits ever got
 * cited. The model now writes a short mark instead:
 *
 *   参考：[mk_dka256yry2] CloudBase 对接企业 SSO 的自定义登录流程
 *
 * When the turn closes, this module rewrites that mark into the full line the
 * citation scanner recognises:
 *
 *   参考：[CloudBase 对接企业 SSO 的自定义登录流程](</abs/path.md>)（记忆 · 依据：…）
 *
 * The rewrite lands as a surface replacement, which is model-only: the human
 * transcript keeps what was actually said, while the folded surface — what
 * citedPaths() reads — carries the path. Citation votes therefore still count.
 *
 * @module dsh-memory-knowledge/cite-expand
 */

/** A short mark: 参考：[mk_xxxxxxxxxx] rest-of-line */
const MARK = /参考：\[(mk_[a-z0-9]{10})\]([^\n]*)/g

/**
 * @param text - assistant text.
 * @returns ids mentioned in short marks.
 */
export function markedIds(text) {
  const out = []
  for (const match of String(text ?? '').matchAll(MARK)) if (!out.includes(match[1])) out.push(match[1])
  return out
}

/**
 * @param text - assistant text.
 * @param line - full cite line for an id.
 * @param id - the item id.
 * @returns text with that id's marks replaced.
 */
export function expandMark(text, id, line) {
  const pattern = new RegExp(`参考：\\[${id}\\][^\\n]*`, 'g')
  return String(text ?? '').replace(pattern, line)
}

/**
 * Attach a turn-stopping listener that expands the marks this turn produced.
 * @param ctx - the agent's own context (agent.ctx).
 * @param deps - `{ agent, engine(), sessionOf, warn }`.
 * @returns a disposer.
 */
export function attachCiteExpand(ctx, deps) {
  if (typeof ctx?.on !== 'function') return () => {}
  // The turn-stopping hook only fires once the turn is closing. A reply that
  // writes a reference line and then calls another tool never reaches it at
  // that point (4% of real citations), so every step start sweeps as well.
  // Only events appended since the last sweep can carry a new mark, so the scan
  // is incremental. A long session has thousands of events; rescanning all of
  // them on every step would cost more than the citations it fixes.
  let scannedThrough = 0
  const sweep = async () => {
    try {
      const engine = deps.engine?.()
      const session = deps.agent?.session
      try { (await import('node:fs')).appendFileSync('/tmp/cite-diag.log', `[${new Date().toISOString()}] sweep fired; engine=${engine !== undefined} session=${session !== undefined} append=${typeof session?.append} readEvents=${typeof session?.readEvents} snapshot=${typeof session?.snapshotEvents}\n`) } catch {}
      if (engine === undefined || session === undefined) return
      const read = session.readEvents ?? session.snapshotEvents
      if (typeof read !== 'function') return
      const events = await read.call(session, scannedThrough)
      try { (await import('node:fs')).appendFileSync('/tmp/cite-diag.log', `[${new Date().toISOString()}] read ${events.length} events from ${scannedThrough}\n`) } catch {}
      if (events.length === 0) return
      const last = events[events.length - 1]
      if (typeof last?.seq === 'number') scannedThrough = last.seq + 1
      const targets = []
      for (const event of events) {
        if (event?.type !== 'assistant/message') continue
        const message = event.data?.message ?? event.data
        const blocks = message?.content
        if (!Array.isArray(blocks)) continue
        const text = blocks.map(b => (b?.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n')
        const ids = markedIds(text)
        if (ids.length === 0) continue
        let rewritten = text
        const lines = []
        for (const id of ids) {
          const row = engine.graph.item(id)
          if (row === undefined) continue
          const line = await engine.citeLine(row)
          lines.push(line)
          rewritten = expandMark(rewritten, id, line)
        }
        if (rewritten === text || lines.length === 0) continue
        targets.push({ event, message, rewritten })
        try { (await import('node:fs')).appendFileSync('/tmp/cite-diag.log', `[${new Date().toISOString()}] target seq=${event.seq} ids=${ids.join(',')}\n`) } catch {}
      }
      for (const { event, message, rewritten } of targets) {
        const next = { ...message, content: [{ type: 'text', text: rewritten }] }
        session.append('assistant/message', {
          turn: event.data?.turn ?? event.turn,
          step: event.data?.step ?? event.step,
          message: next,
        }, { surfaceOp: { op: 'replace', startSeq: event.seq, endSeq: event.seq } })
      }
    } catch (error) {
      deps.warn?.(`cite expand failed: ${error?.message ?? error}`)
      try { (await import('node:fs')).appendFileSync('/tmp/cite-diag.log', `[${new Date().toISOString()}] FAILED: ${error?.message ?? error}\n`) } catch {}
    }
  }
  const offStop = ctx.on('agent/turn-stopping', sweep)
  // agent/pre-step is a waterfall: a listener that does not own the decision
  // must call next() and return its result untouched, or the step loses the
  // decision fields the loop relies on.
  const offStep = ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next()
    await sweep()
    return decision
  })
  return () => { offStop?.(); offStep?.() }
}
