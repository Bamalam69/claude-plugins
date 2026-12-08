import type { EngineInterface as Engine, Register, TurnCompleteInput } from 'claude-code'

// The queue is a plain markdown checklist anyone can read or edit:
//   - [ ] waiting   - [~] being worked on now   - [x] done
const HEADER =
  '# Work queue\n\n' +
  'Add tasks with `/later <task>`, or edit this file. When Claude finishes a turn,\n' +
  'it starts the first `- [ ]` item. `/queue pause` stops that; `/queue resume` restarts it.\n\n'

const ITEM = /^- \[( |~|x)\] (.*)$/

type Item = { mark: ' ' | '~' | 'x'; text: string; line: number }

let isPaused = false

async function queuePath($: Engine): Promise<string> {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '.'
  return `${home.replace(/\\/g, '/')}/.claude/work-queue.md`
}

async function load($: Engine): Promise<{ path: string; lines: string[] }> {
  const path = await queuePath($)
  let text = HEADER
  try {
    text = await $.fs.read(path)
  } catch {
    // no queue yet: start from the header
  }
  return { path, lines: text.replace(/\r\n/g, '\n').split('\n') }
}

function items(lines: string[]): Item[] {
  return lines.flatMap((l, line) => {
    const m = ITEM.exec(l)
    return m ? [{ mark: m[1] as Item['mark'], text: m[2] ?? '', line }] : []
  })
}

async function save($: Engine, path: string, lines: string[]): Promise<void> {
  await $.fs.write(path, lines.join('\n'))
  showCount($, lines)
}

function showCount($: Engine, lines: string[]): void {
  const waiting = items(lines).filter(i => i.mark === ' ').length
  $.ui.status(
    waiting === 0 ? undefined : `📋 ${waiting} queued${isPaused ? ' (paused)' : ''}`,
  )
}

async function add($: Engine, task: string): Promise<number> {
  const { path, lines } = await load($)
  while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop()
  lines.push(`- [ ] ${task.replace(/\s+/g, ' ').trim()}`, '')
  await save($, path, lines)
  return items(lines).filter(i => i.mark === ' ').length
}

function describe(lines: string[]): string {
  const all = items(lines).filter(i => i.mark !== 'x')
  if (all.length === 0) return 'The work queue is empty.'
  return all
    .map((i, n) => `${n + 1}. ${i.mark === '~' ? '(in progress) ' : ''}${i.text}`)
    .join('\n')
}

// Decide whether to start the next queued task when a turn ends.
function shouldPickUpNext(e: TurnCompleteInput): boolean {
  if (isPaused) return false
  if (e.agentId !== undefined) return false // a subagent's turn, not the main conversation
  if (e.reason !== 'answer') return false // interrupted, refused or errored: let the person steer
  // A turn that ends on a question is waiting for the person's answer.
  const lastLine = e.answer.trim().split('\n').pop() ?? ''
  return !lastLine.trim().endsWith('?')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'later',
      description: 'Add a task to the work queue (works while Claude is busy)',
      argumentHint: '<task>',
      immediate: true,
    })
    await $.command.register({
      name: 'queue',
      description: 'Show the work queue, or pause / resume automatic pickup',
      argumentHint: '[pause|resume]',
      immediate: true,
    })
    await $.tool.register({
      name: 'queue_add',
      title: 'Add to work queue',
      description:
        "Add a task to the person's work queue (a markdown checklist). Use it when the " +
        'person asks for something to be done later, or gives several tasks at once: do ' +
        'the first now and queue the rest. Queued tasks start automatically, one per turn, ' +
        'after the current work finishes.',
      inputSchema: {
        type: 'object',
        properties: { task: { type: 'string', description: 'The task, in one self-contained line' } },
        required: ['task'],
      },
      isDeferred: false,
    })
    const { lines } = await load($)
    showCount($, lines)
    return next(e)
  })

  on('command.run', { command: 'later' }, async ($, e) => {
    const task = e.args.trim()
    if (task === '') return { text: 'Usage: /later <task>' }
    const waiting = await add($, task)
    return { text: `Queued (${waiting} waiting): ${task}` }
  })

  on('command.run', { command: 'queue' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'pause') isPaused = true
    if (arg === 'resume') isPaused = false
    const { path, lines } = await load($)
    showCount($, lines)
    const state = isPaused ? 'Automatic pickup is paused.' : 'Automatic pickup is on.'
    return { text: `${describe(lines)}\n\n${state}\nFile: ${path}` }
  })

  on('tool.run', { tool: 'mcp__work-queue__queue_add' }, async ($, e) => {
    const task = String((e as { task?: unknown }).task ?? '').trim()
    if (task === '') return { deny: 'queue_add needs a non-empty task.' }
    const waiting = await add($, task)
    return { result: { waiting }, content: [{ type: 'text', text: `Queued. ${waiting} task(s) waiting.` }] }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result

    const { path, lines } = await load($)
    const list = items(lines)

    // The task that was in progress has had its turn: mark it done.
    const current = list.find(i => i.mark === '~')
    if (current) {
      lines[current.line] = e.reason === 'answer'
        ? `- [x] ${current.text}`
        : `- [ ] ${current.text}` // interrupted: put it back in the queue
    }

    const nextItem = list.find(i => i.mark === ' ')
    if (nextItem && shouldPickUpNext(e)) {
      lines[nextItem.line] = `- [~] ${nextItem.text}`
      await save($, path, lines)
      void $.prompt.submit({
        text: `Next task from the work queue (${path}):\n\n${nextItem.text}`,
      })
    } else if (current) {
      await save($, path, lines)
    } else {
      showCount($, lines)
    }
    return result
  })
}
