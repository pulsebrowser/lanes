#!/usr/bin/env node
/**
 * The scheduled tasks a lane owns (0.8.0, borrowed from Claude Code Projects, where a project's tasks pause with it).
 *
 *   node scripts/lane-tasks.mjs add <slug> <task>      # this lane made the scheduled task <task>
 *   node scripts/lane-tasks.mjs remove <slug> <task>   # the task was deleted, or moved to another lane
 *   node scripts/lane-tasks.mjs list [<slug>]          # who owns which task; with no slug, also the tasks no lane owns
 *
 * The names go into the lane's `tasks` list in lanes.json. The conductor's table prints them under the lane, and
 * retire-lane.mjs names them, so a retired lane's tasks are stopped or moved, not left running with no owner.
 * This script only RECORDS ownership: it never creates, stops or deletes a scheduled task (an app action).
 * A task has one owner: `add` refuses a name another lane already owns (remove it there first).
 * The registry is changed under the same lock file as a claim (`lanes.json.lock`) and re-read under it.
 *
 * Env: LANE_REGISTRY (tests: path of lanes.json), LANE_TASKS_DIR (tests: the scheduled tasks folder), CLAUDE_PROJECT_DIR.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { withLock, writeWhole } from './lock.mjs'
import { loadBrainConfig, isSafeSlug } from './brain-config.mjs'

const TASK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/
const [cmd, slug, task] = process.argv.slice(2)
const fail = (msg) => { process.stderr.write(msg + '\n', () => process.exit(1)); return new Promise(() => {}) }
const usage = 'Usage: lane-tasks.mjs add <slug> <task> | remove <slug> <task> | list [<slug>]'

if (!['add', 'remove', 'list'].includes(cmd)) await fail(usage)
if (cmd !== 'list' && (!isSafeSlug(slug) || !TASK.test(task ?? ''))) {
  await fail(`${usage}\nA task name is 1 to 80 letters, digits, dots, dashes or underscores (the scheduled task's id).`)
}
if (cmd === 'list' && slug !== undefined && !isSafeSlug(slug)) await fail(usage)
const config = loadBrainConfig()
const registry = process.env.LANE_REGISTRY || path.join(config.lanesDir, 'lanes.json')
if (!existsSync(registry)) await fail(`No lanes registry at ${registry}.`)
const tasksOf = (l) => (Array.isArray(l?.tasks) ? l.tasks.filter((t) => typeof t === 'string' && TASK.test(t)) : [])

if (cmd === 'list') {
  const lanes = (JSON.parse(readFileSync(registry, 'utf8')).lanes || []).filter((l) => isSafeSlug(l?.slug))
  const shown = lanes.filter((l) => (slug ? l.slug === slug : tasksOf(l).length))
  if (slug && !shown.length) await fail(`No lane "${slug}" in ${registry}.`)
  const out = shown.map((l) => `${l.slug}${l.retired ? ' (retired)' : ''}: ${tasksOf(l).join(', ') || 'no scheduled tasks'}`)
  if (!slug) {
    // The scheduled tasks on disk (one folder with a SKILL.md each) that no lane owns: give each an owner.
    let onDisk = []
    try {
      const d = process.env.LANE_TASKS_DIR || config.scheduledTasksDir
      onDisk = d && existsSync(d) ? readdirSync(d).filter((n) => TASK.test(n) && existsSync(path.join(d, n, 'SKILL.md'))) : []
    } catch { onDisk = [] }
    const owned = new Set(lanes.flatMap(tasksOf))
    const loose = onDisk.filter((n) => !owned.has(n)).sort()
    if (loose.length) out.push(`No lane owns: ${loose.join(', ')}`)
  }
  process.stdout.write((out.length ? out.join('\n') : 'No lane owns a scheduled task.') + '\n')
} else {
  const locked = withLock(registry, () => {
    const data = JSON.parse(readFileSync(registry, 'utf8'))
    const lane = (data.lanes || []).find((l) => l?.slug === slug)
    if (!lane) return { error: `No lane "${slug}" in ${registry}.` }
    const mine = tasksOf(lane)
    if (cmd === 'add') {
      if (lane.retired) return { error: `The "${slug}" lane was retired on ${lane.retired}: give the task to a live lane.` }
      const other = (data.lanes || []).find((l) => l !== lane && tasksOf(l).includes(task))
      if (other) return { error: `${task} belongs to the ${other.slug} lane. A task has one owner: run "remove ${other.slug} ${task}" first.` }
      if (mine.includes(task)) return { note: `${task} is already the ${slug} lane's.` }
      lane.tasks = [...mine, task]
    } else {
      if (!mine.includes(task)) return { note: `${task} is not the ${slug} lane's; nothing changed.` }
      lane.tasks = mine.filter((t) => t !== task)
      if (!lane.tasks.length) delete lane.tasks
    }
    writeWhole(registry, JSON.stringify(data, null, 2) + '\n')
    return { note: cmd === 'add' ? `${task} is now the ${slug} lane's.` : `${task} is no longer the ${slug} lane's.` }
  }, { tries: 200 })
  const result = locked.lockError ? { error: 'lanes.json is locked by another writer; try again.' } : locked
  if (result.error) await fail(result.error)
  process.stdout.write(result.note + '\n')
}
