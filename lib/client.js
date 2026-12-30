/**
 * dsh-memory-knowledge — browser half.
 *
 * A left-sidebar entry ("记忆知识库") that opens a main-area page with:
 * status, actions (run now, rescan, repair task, import), recent changes with
 * diff and undo, and settings saved through the Host's config editor.
 *
 * Every action goes through the same-origin routes under /memory-knowledge,
 * which call the same engine methods the agent tools use.
 */
window.__ModuleLoader__.load({
  id: 'dsh-memory-knowledge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React
        // react-dom is part of the browser module table, but resolve it lazily and
    // fall back to the native title attribute rather than risk the whole page
    // failing to load over a tooltip.
    let createPortalFn
    try { createPortalFn = typeof require === 'function' ? require('react-dom').createPortal : undefined } catch { createPortalFn = undefined }

    const PANEL_ID = 'dsh-memory-knowledge'
    const ROUTE = '/memory-knowledge'
    const MODULE = { ctx: null }

    /** Localized text: Chinese first, English when the host locale is English. */
    function lang() {
      try {
        const locale = MODULE.ctx && typeof MODULE.ctx.get === 'function' ? MODULE.ctx.get('locale') : null
        const value = String((locale && (locale.current || locale.locale || (locale.get && locale.get()))) || navigator.language || 'zh')
        return value.toLowerCase().startsWith('en') ? 'en' : 'zh'
      } catch { return 'zh' }
    }
    const T = {
      zh: {
        title: '记忆知识库', loading: '加载中…', failed: '加载失败', retry: '重试',
        memory: '长期记忆', staging: '短期记忆', archive: '废案', disputed: '有争议', skills: 'Skill', pendingEdits: '待处理的人工修改', imports: '待导入',
        lastRun: '上次整理', never: '还没有整理过', task: '整理任务', taskMissing: '未建立',
        runNow: '立即整理', rescan: '重新扫描文件', repair: '修复整理任务',
        importTitle: '导入资料', importHint: '填一个目录或文件的绝对路径（.md/.txt），由下次整理逐块读入，源文件不会被改动。', importBtn: '加入导入队列',
        recent: '最近改动', noRecent: '还没有改动', diff: '看改动', hideDiff: '收起', undo: '撤销', undone: '已撤销',
        settings: '设置', save: '保存', saved: '已保存', time: '每天整理时间', enabled: '启用夜间整理', preset: '整理用的 agent 预设（留空=默认）',
        autoInject: '每轮自动检索记忆（关掉则改回由对话自己判断要不要查）',
        autoInjectMode: '检索方式',
        autoInjectModeHint: '自动注入 = 宿主每轮自动查一次并把 5 条结果塞进上下文，模型不判断。\n提示判断 = 宿主每轮只提醒一句，由模型自己决定要不要调 mk_recall、自己选检索词。',
        autoInjectHint: '开启 = 宿主在每轮用户消息后自动查一次记忆并注入 5 条结果，不再往系统提示里放「每轮必查」规则。\n关闭 = 回到旧模式，由对话自己决定要不要调 mk_recall。\n两种模式只生效一个，不会重复检索。',
        tag: '快照标签名',
        extra: '给整理员的补充要求（可选）',
        extraHint: '整理员每晚按固定流程干活；这里写的内容会追加到它的规则最后，用来调整它的判断倾向。\n\n可以写：\n· 哪些内容别记（如"别记一次性任务"）\n· 哪些内容要多留意（如"多关注定价和客户口径"）\n· 按什么分类归档\n\n不用写"结论/为什么/边界"这类格式要求——那些规则已经内置了。留空 = 只用默认规则。', votes: '转正需要的引用票数', expire: '短期记忆多少天未用就释放（删除，不留档）',
        recallLimit: '每次查询返回条数', snippet: '片段长度（字）', confirmUndo: '确定撤销这次改动吗？会恢复到改动前的版本。',
        ops: { add: '新增', update: '更新', supersede: '取代', retire: '作废', promote: '转正', expire: '过期释放', resolve: '处理争议', link: '加关系', unlink: '删关系', merge: '合并', dispute: '标争议', confirm: '确认', forget: '遗忘', 'human-add': '人工新增', 'human-edit': '人工修改', 'human-delete': '人工删除', move: '移动', restamp: '补 ID', 'adopt-copy': '复制件', undo: '撤销', skill: '生成 Skill', import: '导入', task: '整理任务' },
        actors: { human: '你', curator: '整理员', agent: '对话', plugin: '插件', command: '命令' },
      },
      en: {
        title: 'Memory knowledge base', loading: 'Loading…', failed: 'Failed to load', retry: 'Retry',
        memory: 'Memory', staging: 'Staging', archive: 'Retired', disputed: 'Disputed', skills: 'Skills', pendingEdits: 'Pending hand edits', imports: 'Queued imports',
        lastRun: 'Last curation', never: 'Never', task: 'Nightly task', taskMissing: 'Not created',
        runNow: 'Curate now', rescan: 'Rescan files', repair: 'Repair task',
        importTitle: 'Import notes', importHint: 'Absolute path of a folder or file (.md/.txt). The next curation reads it chunk by chunk; the source is never modified.', importBtn: 'Queue import',
        recent: 'Recent changes', noRecent: 'No changes yet', diff: 'Diff', hideDiff: 'Hide', undo: 'Undo', undone: 'Undone',
        settings: 'Settings', save: 'Save', saved: 'Saved', time: 'Daily curation time', enabled: 'Nightly curation', preset: 'Curator agent preset (empty = default)',
        tag: 'Snapshot tag',
        extra: 'Extra instructions for the curator (optional)',
        extraHint: 'The curator follows a fixed nightly routine. Whatever you write here is appended to the end of its rules to steer its judgement.\n\nUseful for: what not to record (e.g. "skip one-off tasks"), what to watch for (e.g. "focus on pricing and customer scope"), or how to categorise.\n\nYou do not need to restate the claim/why/scope format — those rules are built in. Empty = default rules only.', votes: 'Citations needed to promote', expire: 'Release (delete) unused staging after (days)',
        recallLimit: 'Results per recall', snippet: 'Snippet length (chars)', confirmUndo: 'Undo this change? The item returns to its previous version.',
        ops: {}, actors: {},
      },
    }
    const t = key => (T[lang()][key] ?? T.zh[key] ?? key)
    const opName = op => (T[lang()].ops[op] ?? T.zh.ops[op] ?? op)
    const actorName = actor => (T[lang()].actors[actor] ?? T.zh.actors[actor] ?? actor)

    async function api(action, body) {
      const init = body === undefined
        ? { method: 'GET', credentials: 'same-origin' }
        : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      const response = await fetch(`${ROUTE}/${action}`, init)
      let data
      try { data = await response.json() } catch { data = { ok: false, message: `HTTP ${response.status}` } }
      if (!response.ok && data.ok !== false) data.ok = false
      return data
    }

    const css = `
.dmk-page{height:100%;overflow:auto;box-sizing:border-box;color:var(--dsw-alias-label-primary,inherit);font-size:14px}
.dmk-col{max-width:960px;margin:0 auto;padding:0 clamp(24px,4vw,48px) 48px}
.dmk-page h1{font-size:20px;line-height:28px;font-weight:500;margin:0 0 4px;padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.dmk-page h2{font-size:16px;font-weight:600;margin:28px 0 10px}
.dmk-sub{color:var(--dsw-alias-label-secondary,inherit);font-size:13px;margin:0 0 12px}
.dmk-path{margin:4px 0 12px}
.dmk-path code{font-size:11px;opacity:.85;user-select:all}
.dmk-cards{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}
.dmk-card{min-width:104px;padding:10px 14px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.25));border-radius:8px;background:var(--dsw-alias-card-fill,transparent)}
.dmk-card b{display:block;font-size:20px;font-weight:600}
.dmk-card span{color:var(--dsw-alias-label-secondary,inherit);font-size:12px}
.dmk-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.dmk-btn{padding:5px 12px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));background:transparent;color:var(--dsw-alias-label-primary,inherit);cursor:pointer;font-size:13px}
/* The generic hover fill would repaint a primary button grey, so the primary
   variant owns its hover and disabled colours.
   The label colour must be label-primary-foreground, NOT label-on-color: the
   fill inverts with the theme (near-black in light, near-white in dark) while
   label-on-color is always white, so the dark theme rendered a white block with
   invisible white text. label-primary-foreground is the token the host's own
   primary buttons pair with that fill, and it inverts too. */
.dmk-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12))}
.dmk-btn:disabled{opacity:.5;cursor:default}
.dmk-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#3b6fd8);color:var(--dsw-alias-label-primary-foreground,#fff)}
.dmk-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#2f5fbe);border-color:transparent}
/* Disabled keeps the normal fill and only fades it. Swapping in
   button-primary-dimmed looked reasonable but that token is a LIGHT surface in
   the light theme (bluish-100) while the paired label is white — 1.16:1, i.e.
   '整理中…' was invisible. Fading the proven combination instead guarantees the
   label and fill still invert together. */
.dmk-btn-primary:disabled{background:var(--dsw-alias-button-primary-fill,#3b6fd8);color:var(--dsw-alias-label-primary-foreground,#fff);opacity:.55;cursor:default}
.dmk-msg{margin:6px 0;font-size:13px}
.dmk-msg.ok{color:var(--dsw-alias-state-success-primary,inherit)}
.dmk-msg.err{color:var(--dsw-alias-state-error-primary,inherit)}
.dmk-list{border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.2))}
.dmk-item{padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.15))}
.dmk-item a{color:var(--dsw-alias-link,inherit)}
.dmk-pre{font-size:13px;line-height:1.7;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));padding:10px 12px;border-radius:6px;margin-top:6px}
/* The change view renders stored Markdown as prose: bold, headings, quotes. */
.dmk-line{white-space:pre-wrap;word-break:break-word;padding:0 4px;border-radius:3px}
.dmk-line-blank{line-height:.8}
.dmk-line-gap{opacity:.4;text-align:center}
.dmk-line-add{background:var(--dsw-alias-file-diff-added-bg,rgba(0,255,0,.10))}
.dmk-line-del{background:var(--dsw-alias-file-diff-deleted-bg,rgba(255,0,0,.10));text-decoration:line-through;opacity:.75}
.dmk-md-h{font-weight:600;font-size:14px}
.dmk-md-quote{opacity:.75;border-left:3px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));padding-left:8px}
.dmk-md-rule{border-top:1px solid rgba(127,127,127,.3);height:0;margin:6px 0}
.dmk-md-code{font-family:ui-monospace,monospace;font-size:12px;background:rgba(127,127,127,.15);padding:0 3px;border-radius:3px}
.dmk-del{background:var(--dsw-alias-file-diff-deleted-bg,rgba(255,0,0,.12));text-decoration:line-through;border-radius:2px}
.dmk-ins{background:var(--dsw-alias-file-diff-added-bg,rgba(0,255,0,.15));border-radius:2px;text-decoration:none}
.dmk-field{display:flex;flex-direction:column;gap:4px;margin:10px 0;max-width:560px}
.dmk-field input,.dmk-field textarea{padding:6px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));background:var(--dsw-alias-card-fill,transparent);color:inherit;font:inherit}
.dmk-field textarea{min-height:60px}
.dmk-check{display:flex;gap:6px;align-items:center;margin:10px 0}
/* A hint rendered by CSS, not the native title attribute: in Electron a title
   tooltip waits 1-2s before appearing and is easy to miss, which read as 'the ?
   does nothing'. A sibling bubble appears on hover/focus immediately, and
   position:absolute keeps it out of the page's overflow:auto scroll box. */
.dmk-hint{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.55));color:var(--dsw-alias-label-secondary,inherit);font-size:10px;line-height:1;cursor:help;margin-left:6px;flex:none;position:relative;user-select:none}
.dmk-hint:hover,.dmk-hint:focus{border-color:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary));color:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary))}
/* Hidden by default. Without this the bubble is a normal block child of the ?,
   so it renders all the time — the 'always popping up' bug. display:none (not
   opacity) keeps it out of layout and out of the accessibility tree too. */
/* The bubble must paint above the textarea that follows the label. Raising the
   hint's own z-index was not enough: its ancestors are ordinary flow boxes, so
   the later textarea still painted over it (measured: every sampled point of
   the bubble was covered by TEXTAREA or .dmk-col). The label itself is lifted
   into a stacking context while its hint is hovered. */
/* The bubble is positioned absolutely and rendered into document.body, not
   inside the field: every ancestor here is an ordinary flow box, so a nested
   bubble loses the stacking fight with the next input (measured: all sampled
   points covered by TEXTAREA) and an in-flow bubble instead shoved the form
   downwards by ~107px. A portal avoids both. */
.dmk-tip{position:fixed;z-index:2000;max-width:min(420px,80vw);padding:9px 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-card-fill,#fff));color:var(--dsw-alias-label-primary,inherit);font-size:12px;line-height:1.6;font-weight:400;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.2);text-align:left;pointer-events:none}
.dmk-panel-icon{opacity:.85}
.dmk-panel-icon.active{opacity:1}
`

    function Icon({ size, active }) {
      const s = size || 18
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', className: active ? 'dmk-panel-icon active' : 'dmk-panel-icon', 'aria-hidden': true },
        h('path', { d: 'M4 5.5C4 4.67 4.67 4 5.5 4H11v16H5.5C4.67 20 4 19.33 4 18.5v-13Z', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M20 5.5C20 4.67 19.33 4 18.5 4H13v16h5.5c.83 0 1.5-.67 1.5-1.5v-13Z', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('circle', { cx: 16.5, cy: 13.5, r: 1.3, fill: 'currentColor' }),
        h('circle', { cx: 15.2, cy: 9.6, r: 1, fill: 'currentColor' }),
        h('path', { d: 'M16.5 13.5l-1.3-3.9M16.5 13.5l1.8 1.6', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
    }

    function formatTime(ms) {
      if (!ms) return ''
      try {
        const diff = Date.now() - ms
        if (diff < 3_600_000) return `${Math.max(1, Math.round(diff / 60_000))} 分钟前`
        if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} 小时前`
        return new Date(ms).toLocaleString()
      } catch { return String(ms) }
    }

    /**
     * Inline Markdown → elements: **bold**, __bold__, `code`.
     * @param text - a run of text with no line breaks.
     * @param key - key factory.
     * @returns array of strings and elements.
     */
    function inlineMarkdown(text, key) {
      const out = []
      const re = /\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+?)`/g
      let last = 0
      let m
      while ((m = re.exec(text)) !== null) {
        if (m.index > last) out.push(text.slice(last, m.index))
        if (m[3] !== undefined) out.push(h('code', { key: key(), className: 'dmk-md-code' }, m[3]))
        else out.push(h('b', { key: key() }, m[1] ?? m[2]))
        last = re.lastIndex
      }
      if (last < text.length) out.push(text.slice(last))
      return out
    }

    /**
     * Split a line's block marker off: `# 标题`, `> 引用`, `- 项`, `---`.
     * @param line - one line, diff prefix already removed.
     * @returns `{ block, rest }` where block is h/quote/bullet/rule/plain.
     */
    function blockOf(line) {
      let m
      if ((m = /^\s*#{1,6}\s+(.*)$/.exec(line)) !== null) return { block: 'h', rest: m[1] }
      if ((m = /^\s*>\s?(.*)$/.exec(line)) !== null) return { block: 'quote', rest: m[1] }
      if (/^\s*([-*_]\s*){3,}$/.test(line)) return { block: 'rule', rest: '' }
      if ((m = /^\s*[-*+]\s+(.*)$/.exec(line)) !== null) return { block: 'bullet', rest: m[1] }
      return { block: 'plain', rest: line.replace(/^\s+/, '') }
    }

    /**
     * Render a change as readable prose.
     *
     * Items are stored as Markdown, and diffOf() returns either the full body
     * (for an add) or a line diff whose lines start with a two-character marker
     * — `  ` unchanged, `~ ` edited in place (with [-old-]{+new+} inside),
     * `+ ` added, `- ` removed — plus `…` for skipped context. That marker has
     * to be consumed before the Markdown is read: left in, `- 一行` is a removed
     * line that looks like a bullet, and every edited line starts with a stray
     * `~`. The file on disk is never touched; only the display is rendered.
     */
    function DiffText({ text }) {
      const raw = String(text ?? '').split('\n')
      const isDiff = raw.length > 0 && raw.every(line => line === '' || line === '…' || /^[ ~+-] /.test(line))
      let n = 0
      const key = () => `d${n++}`
      const rows = raw.map(line => {
        let sign = ' '
        let body = line
        if (isDiff && line !== '…' && line.length >= 2) { sign = line[0]; body = line.slice(2) }
        if (line === '…') return h('div', { key: key(), className: 'dmk-line dmk-line-gap' }, '⋯')
        if (body.trim() === '') return h('div', { key: key(), className: 'dmk-line dmk-line-blank' }, '\u00a0')
        const { block, rest } = blockOf(body)
        // Inline change marks inside an edited line.
        const parts = []
        const re = /\[-([\s\S]*?)-\]|\{\+([\s\S]*?)\+\}/g
        let last = 0
        let m
        while ((m = re.exec(rest)) !== null) {
          if (m.index > last) parts.push(...inlineMarkdown(rest.slice(last, m.index), key))
          const removed = m[1] !== undefined
          parts.push(h(removed ? 'del' : 'ins', { key: key(), className: removed ? 'dmk-del' : 'dmk-ins' }, inlineMarkdown(removed ? m[1] : m[2], key)))
          last = re.lastIndex
        }
        if (last < rest.length) parts.push(...inlineMarkdown(rest.slice(last), key))
        const content = block === 'rule' ? [] : block === 'bullet' ? ['• ', ...parts] : parts
        const rowClass = sign === '+' ? 'dmk-line-add' : sign === '-' ? 'dmk-line-del' : ''
        return h('div', { key: key(), className: `dmk-line dmk-md-${block} ${rowClass}` }, content)
      })
      return h('div', { className: 'dmk-pre' }, rows)
    }

    function Recent({ items, reload }) {
      const [open, setOpen] = useState({})
      const [busy, setBusy] = useState('')
      const [note, setNote] = useState('')
      const [confirming, setConfirming] = useState('')
      // Both handlers talk to the host, so both can reject when it restarts. An
      // uncaught rejection left 撤销 disabled with the spinner stuck on that row.
      const toggle = async (change) => {
        if (open[change] !== undefined) { setOpen(o => { const n = { ...o }; delete n[change]; return n }); return }
        try {
          const data = await api('diff', { change })
          setOpen(o => ({ ...o, [change]: data.text || '（这次改动没有可显示的差异）' }))
        } catch (error) {
          setNote(`读取差异失败：${error?.message ?? error}`)
        }
      }
      const undo = async (change) => {
        setBusy(change)
        setConfirming('')
        try {
          const data = await api('undo', { change })
          setNote(data.ok ? (data.detail ? `已撤销：${data.detail}` : '已撤销') : (data.message || data.detail || '撤销失败'))
          reload()
        } catch (error) {
          setNote(`撤销失败：${error?.message ?? error}`)
        } finally {
          setBusy('')
        }
      }
      if (!items || items.length === 0) return h('div', { className: 'dmk-sub' }, t('noRecent'))
      return h('div', null,
        note ? h('div', { className: `dmk-msg ${note.startsWith('已撤销') ? 'ok' : 'err'}` }, note) : null,
        h('div', { className: 'dmk-list' }, items.map(item => h('div', { className: 'dmk-item', key: item.change },
          h('div', { className: 'dmk-row' },
            h('span', null, `${opName(item.op)}${item.undid ? `（撤销了${opName(item.undid)}）` : ''} · ${actorName(item.actor)}`),
            // Never leave the row blank: a record whose item is gone (released, or
            // deleted before titles were recorded) used to render as only
            // 「作废 · 你」 with nothing naming what was retired.
            h('span', { title: item.path ?? '' }, item.title || (item.item ? `（条目 ${item.item}）` : '（未记录标题）')),
            h('span', { className: 'dmk-sub', title: new Date(item.at).toLocaleString() }, formatTime(item.at)),
            item.canDiff ? h('button', { className: 'dmk-btn', onClick: () => toggle(item.change) }, open[item.change] !== undefined ? t('hideDiff') : t('diff')) : null,
            item.canUndo
              ? (confirming === item.change
                ? h('span', null,
                  h('button', { className: 'dmk-btn', onClick: () => undo(item.change) }, `确认撤销${item.op === 'add' ? '（会删除这条记忆）' : ''}`),
                  ' ', h('button', { className: 'dmk-btn', onClick: () => setConfirming('') }, '取消'))
                : h('button', { className: 'dmk-btn', disabled: busy === item.change, onClick: () => setConfirming(item.change) }, t('undo')))
              : null),
          // Always the same renderer. It used to branch on whether the text looked
          // like a unified diff and send everything else to a bare pre block, so the
          // same stored Markdown came out dimmed in one entry and raw in the next
          // depending only on whether the diff happened to contain change marks.
          open[item.change] !== undefined ? h(DiffText, { text: open[item.change] }) : null))))
    }

    function Settings({ data, reload }) {
      const [form, setForm] = useState(() => ({
        enabled: data.config.curator.enabled,
        autoInject: data.config.autoInject?.enabled !== false,
        autoInjectMode: data.config.autoInject?.mode ?? 'auto',
        autoInjectLimit: data.config.autoInject?.limit ?? 5,
        time: data.config.curator.time,
        extra: data.config.curator.extraInstructions,
        // One list: a plain line includes, a `!`-prefixed line excludes.
        scopeRestricted: (data.config.capture.includeCwd || []).length > 0,
        scopePaths: [
          ...(data.config.capture.includeCwd || []),
          ...(data.config.capture.excludeCwd || []).map(path => `!${path}`),
        ].join('\n'),
      }))
      const [note, setNote] = useState('')
      const [busy, setBusy] = useState(false)
      const set = key => e => { const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setForm(f => ({ ...f, [key]: value })) }
      const lines = text => String(text || '').split('\n').map(s => s.trim()).filter(Boolean)
      const save = async () => {
        setBusy(true)
        const listed = lines(form.scopePaths)
        const included = form.scopeRestricted ? listed.filter(line => !line.startsWith('!')) : []
        const excluded = listed.filter(line => line.startsWith('!')).map(line => line.slice(1).trim()).filter(Boolean)
        try {
          const data2 = await api('config', { patch: { curator: { enabled: !!form.enabled, time: form.time, extraInstructions: form.extra }, capture: { includeCwd: included, excludeCwd: excluded }, autoInject: { enabled: !!form.autoInject, mode: form.autoInjectMode, limit: Number(form.autoInjectLimit) || 5 } } })
          setNote(data2.ok ? '已保存，插件已按新设置重新加载' : (data2.message || '保存失败'))
          if (data2.ok) setTimeout(reload, 1500)
        } catch (error) {
          setNote(`保存失败：${error?.message ?? error}`)
        } finally {
          setBusy(false)
        }
      }
      // A hoverable "?" whose explanation is rendered as a positioned bubble, so
      // an empty field still says what empty means.
      // The bubble is portalled to document.body and fixed under the "?" , so it
      // cannot be clipped by the page's scroll container nor covered by the
      // next field. The position is measured from the ? on each show.
      const hintMark = (text) => {
        const ref = useRef(null)
        const [at, setAt] = useState(null)
        const show = () => {
          const box = ref.current?.getBoundingClientRect()
          if (box === undefined || box === null) return
          const width = Math.min(420, window.innerWidth * 0.8)
          const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
          const below = box.bottom + 8
          const estHeight = Math.min(320, 24 + text.length * 1.6)
          const flipUp = below + estHeight > window.innerHeight - 8
          setAt({ left, top: flipUp ? Math.max(8, box.top - estHeight - 8) : below, width })
        }
        const hide = () => setAt(null)
        return h('span', {
          className: 'dmk-hint', tabIndex: 0, 'aria-label': text, ref,
          onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide,
        }, '?',
        createPortalFn === undefined || at === null ? null : createPortalFn(
          h('span', { className: 'dmk-tip', role: 'tooltip', style: { left: at.left, top: at.top, width: at.width } }, text),
          document.body,
        ))
      }
      /**
       * The scope block: one switch decides whether the plugin applies to every
       * session or only to the folders listed. Exclusions live in the same list
       * as `!`-prefixed lines instead of a second textarea, so the two settings
       * that express one idea are read and edited in one place.
       */
      const scopeBlock = () => {
        const restricted = !!form.scopeRestricted
        return h('div', { className: 'dmk-scope' },
          h('div', { className: 'dmk-scope-title' },
            h('input', { type: 'checkbox', checked: restricted, onChange: e => setForm(f => ({ ...f, scopeRestricted: e.target.checked })) }),
            '只对指定目录生效',
            hintMark('关闭 = 对所有会话注入记忆并提供工具（默认）。\n开启 = 只有下面列出的目录里的会话生效。')),
          h('div', { className: 'dmk-scope-desc' },
            restricted
              ? '每行一个目录，只对列出的目录生效。以 ! 开头的行表示排除（如 !/Users/me/tmp）。'
              : '当前对所有会话生效。开启上面的开关可限定目录。'),
          restricted
            ? h('textarea', {
              value: form.scopePaths,
              placeholder: '/Users/me/WorkBuddy\n/Users/me/project-a\n!/Users/me/tmp',
              onChange: set('scopePaths'),
            })
            : null)
      }

      const field = (key, label, multiline, type, hint) => h('label', { className: 'dmk-field' },
        h('span', { className: 'dmk-label-row' }, label, hint ? hintMark(hint) : null),
        multiline ? h('textarea', { value: form[key], onChange: set(key) }) : h('input', { type: type || 'text', value: form[key], onChange: set(key) }))
      return h('div', null,
        h('label', { className: 'dmk-check' }, h('input', { type: 'checkbox', checked: !!form.enabled, onChange: set('enabled') }), t('enabled')),
        h('label', { className: 'dmk-check' }, h('input', { type: 'checkbox', checked: !!form.autoInject, onChange: set('autoInject') }), t('autoInject'), hintMark(t('autoInjectHint'))),
        h('label', { className: 'dmk-field' }, h('span', { className: 'dmk-label-row' }, t('autoInjectMode'), hintMark(t('autoInjectModeHint'))),
          h('select', { value: form.autoInjectMode, onChange: set('autoInjectMode') },
            h('option', { value: 'auto' }, '自动注入（宿主查）'),
            h('option', { value: 'hint' }, '提示判断（LLM 查）'))),
        field('autoInjectLimit', '每轮注入条数', false, 'number'),
        field('time', t('time'), false, 'time'),
        scopeBlock(),
        field('extra', t('extra'), true, 'text', t('extraHint')),
        h('div', { className: 'dmk-row' }, h('button', { className: 'dmk-btn', disabled: busy, onClick: save }, busy ? '保存中…' : t('save')), note ? h('span', { className: `dmk-msg ${note.startsWith('已保存') ? 'ok' : 'err'}` }, note) : null))
    }

    function Page() {
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [note, setNote] = useState('')
      const [busy, setBusy] = useState('')
      const [importPath, setImportPath] = useState('')
      const reload = useCallback(async () => {
        try {
          const result = await api('status')
          if (result.ok === false) { setError(result.message || t('failed')); return }
          setError('')
          setData(result)
        } catch (e) {
          setError(String(e && e.message ? e.message : e))
        }
      }, [])
      useEffect(() => {
        reload()
        const timer = setInterval(() => { if (!document.hidden) reload() }, 15000)
        return () => clearInterval(timer)
      }, [reload])
      useEffect(() => {
        if (!note || note.startsWith('已')) return
        const timer = setTimeout(() => setNote(''), 6000)
        return () => clearTimeout(timer)
      }, [note])
      const act = async (action, body) => {
        setBusy(action)
        let result
        try {
          result = await api(action, body || {})
        } catch (error) {
          // fetch rejects when the host restarts or the page loses its socket.
          // Without this the await escaped, setBusy('') never ran, and every
          // button stayed disabled until the page was reloaded by hand.
          setBusy('')
          setNote(`请求失败：${error?.message ?? error}`)
          return
        }
        setBusy('')
        if (result.ok === false) setNote(result.message || result.detail || '操作失败')
        else if (action === 'run-now') setNote('已开始整理，进度在左侧「记忆整理」工作区')
        else if (action === 'scan') {
          const sm = result.summary || {}
          const parts = Object.entries(sm).filter(([, v]) => Array.isArray(v) && v.length > 0).map(([k, v]) => `${{ added: '新增', edited: '修改', moved: '移动', deleted: '删除', restamped: '补ID', copies: '复制', merged: '合并' }[k] || k} ${v.length}`)
          setNote(parts.length > 0 ? parts.join('，') : '文件没有变化')
        } else if (action === 'import') setNote(`已加入 ${result.queued} 个文件${result.unchanged ? `，${result.unchanged} 个没变化已跳过` : ''}`)
        else if (action === 'repair-task') setNote({ created: '整理任务已创建', recreated: '整理任务已重建', repaired: '整理任务已修复', ok: '整理任务正常，不用修', 'time-updated': '整理时间已更新', disabled: '夜间整理已关闭', 'schedule-service-missing': '定时任务服务不可用' }[result.status] || result.status || '完成')
        else setNote('完成')
        reload()
      }
      if (!data && error) return h('div', { className: 'dmk-page' }, h('div', { className: 'dmk-col' }, h('h1', null, t('title')), h('div', { className: 'dmk-msg err' }, `${t('failed')}：${error}`), h('button', { className: 'dmk-btn', onClick: reload }, t('retry'))))
      if (!data) return h('div', { className: 'dmk-page' }, h('div', { className: 'dmk-col' }, h('h1', null, t('title')), h('div', { className: 'dmk-sub' }, t('loading'))))
      const c = data.counts || {}
      const task = data.taskInfo
      const running = data.running
      const card = (value, label) => h('div', { className: 'dmk-card' }, h('b', null, String(value ?? 0)), h('span', null, label))
      const health = task === null
        ? { cls: 'warn', text: '⚠️ 整理任务不见了，点「修复整理任务」重建' }
        : !task.active
          ? { cls: 'warn', text: '⚠️ 夜间整理已暂停' }
          : { cls: 'ok', text: `✅ 每天 ${String(task.time ?? '').slice(0, 5)} 自动整理${data.lastRun ? ` · 上次 ${formatTime(data.lastRun.at)}${data.lastRun.writes ? `，写入 ${data.lastRun.writes} 条` : ''}` : ' · 还没跑过'}` }
      // Build marker. A front-end change that the page never loaded looks
      // identical to a change that did not work, and the two have very different
      // fixes — so the page states which build it is running.
      const BUILD = 'md3'
      return h('div', { className: 'dmk-page' },
        h('div', { className: 'dmk-col' },
          h('h1', { 'data-window-drag': true }, t('title')),
          h('p', { className: 'dmk-sub' }, '每晚由整理员（后台 AI 会话）把对话里想明白的结论整理成记忆，平时不用管。'),
          error && data ? h('div', { className: 'dmk-msg err' }, `刷新失败：${error}（显示的是上次的结果）`) : null,
          h('div', { className: `dmk-health ${health.cls}` }, `${health.text} · 界面版本 ${BUILD}`),
          // The library location, selectable so it can be copied into a terminal
          // or Finder. The status route has always returned it; nothing showed it,
          // and the old 'Memory folder' label promised a button that never existed.
          data.library
            ? h('p', { className: 'dmk-sub dmk-path' },
              '记忆库：',
              h('code', { style: { userSelect: 'all' } }, data.library))
            : null,
          h('div', { className: 'dmk-cards' },
            card(c.memory, '长期记忆'), card(c.staging, '短期记忆'), card(c.archive, '已作废'), card(c.disputed, '有争议'), card(data.skills, 'Skill'), card(data.pendingHumanEdits, '你改过、等确认'), card(data.imports, '排队导入')),
          h('p', { className: 'dmk-sub' }, `短期记忆被别的对话引用后转为长期记忆；${data.config?.pools?.stagingExpireDays ?? 60} 天没人用就释放（直接删除，不留归档），changelog 会留一条记录。长期记忆不淘汰。`),
          h('div', { className: 'dmk-row' },
            h('button', { className: 'dmk-btn dmk-btn-primary', disabled: !!busy || running, onClick: () => act('run-now'), title: running ? '整理正在进行，进度见左侧「记忆整理」工作区' : undefined }, running ? '整理中…' : t('runNow')),
            h('span', { className: 'dmk-sub' }, `会开一个后台整理会话，最多读 ${data.config?.curator?.maxSessionsPerRun ?? 30} 个会话 / ${Math.round((data.config?.curator?.maxCharsPerRun ?? 120000) / 10000)} 万字`),
            h('button', { className: 'dmk-btn', disabled: !!busy, onClick: () => act('scan') }, t('rescan')),
            h('button', { className: 'dmk-btn', disabled: !!busy, onClick: () => act('repair-task') }, t('repair'))),
          note ? h('div', { className: `dmk-msg ${note.startsWith('已') || note.includes('正常') || note.includes('没有变化') ? 'ok' : 'err'}` }, note) : null,
          h('h2', null, t('importTitle')),
          h('div', { className: 'dmk-sub' }, t('importHint')),
          h('div', { className: 'dmk-row' },
            h('input', { style: { flex: 1, minWidth: 260, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35))', background: 'transparent', color: 'inherit' }, value: importPath, onChange: e => setImportPath(e.target.value), placeholder: '/Users/…/doc 或 ~/doc' }),
            h('button', { className: 'dmk-btn', disabled: !!busy || !importPath.trim(), onClick: () => act('import', { path: importPath.trim() }) }, t('importBtn'))),
          h('h2', null, t('recent')),
          h(Recent, { items: data.recent, reload }),
          h('h2', null, t('settings')),
          h(Settings, { data, reload })))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        MODULE.ctx = ctx
        const style = document.createElement('style')
        style.setAttribute('data-dmk', '1')
        style.textContent = css
        document.head.appendChild(style)
        ctx.effect(() => () => style.remove())
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, label: t('title') }, Page))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 6, label: t('title') }, Icon))
      },
    }
  },
})
