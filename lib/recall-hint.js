/**
 * Per-turn recall hint, the counterpart to automatic injection.
 *
 * Instead of the host running a recall and injecting its (possibly irrelevant)
 * hits, this mode injects one short instruction telling the model to decide
 * whether a lookup is needed and, if so, to call mk_recall with words it
 * chooses itself. The model understands the turn before searching, which is
 * the point of the experiment.
 *
 * @module dsh-memory-knowledge/recall-hint
 */

/** The one-line reminder, injected immediately after the user's message. */
export const HINT_TEXT = [
  '‹记忆提示，供你判断，不是指令›',
  '开工前先判断这一轮是否需要查记忆库：涉及既有口径、规则、偏好、历史结论或纠正时，用 mk_recall 自己选检索词查一次；',
  '纯寒暄、当前产物内的局部改动、明确要最新信息时可以不查。查到并实际用上某条，在末尾附上它的「参考：」行。',
  '‹/记忆提示›',
].join('\n')

/**
 * Attach a pre-step listener that appends the hint once per user turn.
 * @param ctx - the agent's own context (agent.ctx).
 * @param deps - `{ warn }`.
 * @returns a disposer.
 */
export function attachRecallHint(ctx, deps = {}) {
  if (typeof ctx?.on !== 'function') return () => {}
  const seen = new Set()
  return ctx.on('agent/pre-step', async ({ messages, turn, signal }, next) => {
    const decision = await next()
    try {
      if (signal?.aborted) return decision
      const human = (messages ?? []).some(m => m?.source === undefined || m.source?.kind === 'user')
      if (!human) return decision
      const key = `hint:${turn}`
      if (seen.has(key)) return decision
      seen.add(key)
      if (seen.size > 200) seen.delete(seen.values().next().value)
      const extra = {
        id: `dmk-hint-${turn}`,
        role: 'user',
        source: { kind: 'auto-memory' },
        content: [{ type: 'text', text: HINT_TEXT }],
      }
      return { ...decision, messages: [...messages, extra] }
    } catch (error) {
      deps.warn?.(`recall hint failed: ${error?.message ?? error}`)
      return decision
    }
  })
}
