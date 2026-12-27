import { describe, it, beforeEach, after as afterAll } from 'node:test'
import { expect } from './helpers.mjs'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 0.8.0, borrowed from Claude Code Projects (part 2): the messaging switch per lane, answers to fact questions that
 * come back to the conductor, a memory file per lane, and scheduled tasks owned by a lane.
 */
const SCRIPT = (n) => path.join(process.cwd(), 'scripts', n)
const dir = mkdtempSync(path.join(os.tmpdir(), 'lanes-part2-'))
const registry = path.join(dir, 'lanes.json')
const tasksDir = path.join(dir, 'scheduled-tasks')
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const env = () => ({ ...process.env, LANE_REGISTRY: registry, LANE_TASKS_DIR: tasksDir })
const node = (script, args, input = '') => spawnSync('node', [SCRIPT(script), ...args], { input, encoding: 'utf8', env: env() })
const table = () => node('conductor-lanes.mjs', []).stdout
const guard = (prompt) => node('lane-guard.mjs', [], JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt, session_id: 'x' })).stdout
const reg = () => JSON.parse(readFileSync(registry, 'utf8'))
const items = (slug) => JSON.parse(readFileSync(path.join(dir, `${slug}.inbox.json`), 'utf8')).items
const lanes = () => [
  { slug: 'conductor', name: 'Conductor', role: 'conductor', sessionId: 'local_c', keywords: [] },
  { slug: 'ops', name: 'Ops', sessionId: 'local_o', description: 'Servers.', keywords: [] },
  { slug: 'research', name: 'Research', sessionId: 'local_r', description: 'Reports.', accepts_messages: false, keywords: [] },
]

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(path.join(tasksDir, 'nightly-sync'), { recursive: true })
  writeFileSync(path.join(tasksDir, 'nightly-sync', 'SKILL.md'), 'x')
  mkdirSync(path.join(tasksDir, 'loose-watch'), { recursive: true })
  writeFileSync(path.join(tasksDir, 'loose-watch', 'SKILL.md'), 'x')
  writeFileSync(registry, JSON.stringify({ lanes: lanes() }))
  writeFileSync(path.join(dir, 'ops.md'), '# Lane: Ops\n\n## Now\n- the box\n')
})

describe('messaging switch', () => {
  it('a lane with accepts_messages false says so in the table; others do not', () => {
    const out = table()
    expect(out).toContain('- messages: refused. Record the request in the inbox, do not send it, and tell Ada to open the lane.')
    expect(out.split('## ops:')[1].split('## research')[0]).not.toContain('messages: refused')
  })
})

describe('answers come back', () => {
  const ask = (slug, produces, text) =>
    node('lane-inbox.mjs', ['add', slug, '--from', 'local_c', '--produces', produces], text).stdout.trim().split(' ')[0]

  it('a fact question is finished with one line, kept on the item and shown under Answers', () => {
    const id = ask('ops', 'answer', 'which day does the nginx change ship?')
    const r = node('lane-inbox.mjs', ['done', 'ops', id, '--answer', 'Tuesday 2027-01-05,\n after the freeze.'])
    expect(r.status).toBe(0)
    const item = items('ops')[0]
    expect(item.answer).toBe('Tuesday 2027-01-05, after the freeze.')
    expect(item.evidence).toBe('none: question answered')
    expect(table()).toContain(`Answers (last 2 days):\n- ops ${id} (`)
    expect(table()).toContain('): Tuesday 2027-01-05, after the freeze.')
    expect(node('lane-inbox.mjs', ['list', 'ops', '--all']).stdout).toContain('answer: Tuesday 2027-01-05')
  })

  it('work is not answered in one line: --answer refuses an item that is not produces: answer', () => {
    const id = ask('ops', 'pr', 'move nginx to one upstream')
    const r = node('lane-inbox.mjs', ['done', 'ops', id, '--answer', 'done'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('is not a question (produces: answer)')
    expect(items('ops')[0].status).toBe('pending')
  })

  it('an answer is one line of at most 300 characters, for one id', () => {
    const a = ask('ops', 'answer', 'q1')
    const b = ask('ops', 'answer', 'q2')
    expect(node('lane-inbox.mjs', ['done', 'ops', a, '--answer', 'x'.repeat(301)]).stderr).toContain('over 300 characters')
    expect(node('lane-inbox.mjs', ['done', 'ops', a, b, '--answer', 'yes']).stderr).toContain('name one id')
    expect(node('lane-inbox.mjs', ['done', 'ops', a, '--answer', '  ']).stderr).toContain('needs the answer')
    expect(items('ops').every((i) => i.status === 'pending')).toBe(true)
  })

  it('an answer older than two days leaves the table; a question still open is not an answer', () => {
    const id = ask('ops', 'answer', 'q old')
    node('lane-inbox.mjs', ['done', 'ops', id, '--answer', 'old news'])
    ask('ops', 'answer', 'q open')
    const data = JSON.parse(readFileSync(path.join(dir, 'ops.inbox.json'), 'utf8'))
    data.items[0].doneAt = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString()
    writeFileSync(path.join(dir, 'ops.inbox.json'), JSON.stringify(data))
    expect(table()).not.toContain('Answers (last')
  })
})

describe('memory per lane', () => {
  it('lane: <slug> names the memory file when it exists, and flags it over the cap', () => {
    expect(guard('lane: ops')).not.toContain('memory file')
    writeFileSync(path.join(dir, 'ops.memory.md'), '# Ops lessons\n- pm2 update hangs on a Node change\n')
    const out = guard('lane: ops')
    expect(out).toContain(`read the lane's memory file ${path.join(dir, 'ops.memory.md')}`)
    expect(out).not.toContain('over its cap')
    writeFileSync(path.join(dir, 'ops.memory.md'), 'x'.repeat(8001))
    expect(guard('lane: ops')).toContain('over its cap of 8,000')
  })

  it('retiring a lane moves its memory file to retired/', () => {
    writeFileSync(path.join(dir, 'ops.memory.md'), '- a lesson\n')
    const r = node('retire-lane.mjs', ['ops'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('memory file moved to')
    expect(existsSync(path.join(dir, 'retired', 'ops.memory.md'))).toBe(true)
    node('retire-lane.mjs', ['ops', '--undo'])
    expect(existsSync(path.join(dir, 'ops.memory.md'))).toBe(true)
  })

  it('retiring a lane moves its memory folder too, and undo brings it back', () => {
    writeFileSync(path.join(dir, 'ops.memory.md'), '- [a lesson](ops.memory/a.md)\n')
    mkdirSync(path.join(dir, 'ops.memory'))
    writeFileSync(path.join(dir, 'ops.memory', 'a.md'), 'detail\n')
    const r = node('retire-lane.mjs', ['ops'])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('memory folder moved to')
    expect(existsSync(path.join(dir, 'retired', 'ops.memory', 'a.md'))).toBe(true)
    expect(existsSync(path.join(dir, 'ops.memory'))).toBe(false)
    node('retire-lane.mjs', ['ops', '--undo'])
    expect(existsSync(path.join(dir, 'ops.memory', 'a.md'))).toBe(true)
  })
})

describe('scheduled tasks belong to a lane', () => {
  it('add records the owner; the table lists it; list shows the tasks no lane owns', () => {
    const r = node('lane-tasks.mjs', ['add', 'ops', 'nightly-sync'])
    expect(r.stdout).toContain('nightly-sync is now the ops lane')
    expect(JSON.stringify(reg().lanes.find((l) => l.slug === 'ops').tasks)).toBe('["nightly-sync"]')
    expect(table()).toContain('- scheduled tasks: nightly-sync')
    const list = node('lane-tasks.mjs', ['list']).stdout
    expect(list).toContain('ops: nightly-sync')
    expect(list).toContain('No lane owns: loose-watch')
    expect(list).not.toContain('No lane owns: loose-watch, nightly-sync')
  })

  it('a task has one owner; remove frees it; bad names and retired lanes are refused', () => {
    node('lane-tasks.mjs', ['add', 'ops', 'nightly-sync'])
    const again = node('lane-tasks.mjs', ['add', 'research', 'nightly-sync'])
    expect(again.status).toBe(1)
    expect(again.stderr).toContain('belongs to the ops lane')
    expect(node('lane-tasks.mjs', ['add', 'ops', 'nightly-sync']).stdout).toContain('already the ops lane')
    expect(node('lane-tasks.mjs', ['add', 'ops', '../x']).status).toBe(1)
    node('lane-tasks.mjs', ['remove', 'ops', 'nightly-sync'])
    expect(reg().lanes.find((l) => l.slug === 'ops').tasks).toBe(undefined)
    expect(node('lane-tasks.mjs', ['add', 'research', 'nightly-sync']).status).toBe(0)
    const data = reg(); data.lanes.find((l) => l.slug === 'ops').retired = '2026-12-01'
    writeFileSync(registry, JSON.stringify(data))
    expect(node('lane-tasks.mjs', ['add', 'ops', 'loose-watch']).stderr).toContain('was retired')
  })

  it('retiring a lane names the tasks it still owns and stops none', () => {
    node('lane-tasks.mjs', ['add', 'ops', 'nightly-sync'])
    const r = node('retire-lane.mjs', ['ops'])
    expect(r.stdout).toContain('It owns 1 scheduled task(s), still running: nightly-sync.')
    expect(existsSync(path.join(tasksDir, 'nightly-sync', 'SKILL.md'))).toBe(true)
  })
})
