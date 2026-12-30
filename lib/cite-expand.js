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
  return ctx.on('agent/turn-stopping', async (_payload) => {
    try {
      const engine = deps.engine?.()
      const session = deps.agent?.session
      if (engine === undefined || session === undefined) return
      const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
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
    }
  })
}
