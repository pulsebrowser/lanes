import { describe, it, beforeEach, after as afterAll } from 'node:test'
import { expect } from './helpers.mjs'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { laneForBranch } from '../scripts/open-prs.mjs'

/**
 * 0.7.0, borrowed from Claude Code Projects: the "Ready for review" group of the conductor's table (each lane's open
 * PRs) and the `who` / `produces` fields of an inbox request.
 */
const SCRIPT = (n) => path.join(process.cwd(), 'scripts', n)
const dir = mkdtempSync(path.join(os.tmpdir(), 'lanes-review-'))
const registry = path.join(dir, 'lanes.json')
const prsFile = path.join(dir, 'prs.json')
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const env = (extra = {}) => ({ ...process.env, LANE_REGISTRY: registry, ...extra })
const inbox = (args, text = '') => spawnSync('node', [SCRIPT('lane-inbox.mjs'), ...args], { input: text, encoding: 'utf8', env: env() })
const table = (extra = {}) => spawnSync('node', [SCRIPT('conductor-lanes.mjs')], { encoding: 'utf8', env: env(extra) })
const items = (slug) => JSON.parse(readFileSync(path.join(dir, `${slug}.inbox.json`), 'utf8')).items
const lanes = [
  { slug: 'conductor', name: 'Conductor', role: 'conductor', sessionId: 'local_c', keywords: [] },
  { slug: 'ops', name: 'Ops', sessionId: 'local_o', description: 'Servers.', keywords: [] },
  { slug: 'pulse-local', name: 'Pulse Local', sessionId: 'local_p', description: 'The app.', branches: ['local/'], keywords: [] },
  { slug: 'web', name: 'Web', sessionId: 'local_w', description: 'The site.', keywords: [] },
]

beforeEach(() => {
  for (const f of ['ops.inbox.json', 'web.inbox.json', 'prs.json']) rmSync(path.join(dir, f), { force: true })
  writeFileSync(registry, JSON.stringify({ lanes }))
  writeFileSync(path.join(dir, 'ops.md'), '# Lane: Ops\n\n## Now\n- the box\n\n## Waiting for Ada\n- merge the nginx PR\n')
})

describe('Ready for review', () => {
  const prs = [
    { number: 12, title: 'nginx: one upstream', url: 'https://github.com/o/r/pull/12', headRefName: 'ops/nginx', isDraft: false },
    { number: 13, title: 'faster import', url: 'https://github.com/o/r/pull/13', headRefName: 'local/import', isDraft: false },
    { number: 14, title: 'half done', url: 'https://github.com/o/r/pull/14', headRefName: 'web/wip', isDraft: true },
    { number: 15, title: 'a bot bump', url: 'https://github.com/o/r/pull/15', headRefName: 'dependabot/npm/x', isDraft: false },
  ]

  it("lists each lane's open PRs in one group, drafts left out, unmatched branches apart", () => {
    writeFileSync(prsFile, JSON.stringify(prs))
    const out = table({ LANES_OPEN_PRS: prsFile }).stdout
    expect(out).toContain('Ready for review: 3 open pull requests. 1 draft not shown.')
    expect(out).toContain('- ops: #12 nginx: one upstream https://github.com/o/r/pull/12')
    expect(out).toContain('- pulse-local: #13 faster import') // `branches` in lanes.json
    expect(out).toContain('- no lane (branch dependabot/npm/x): #15 a bot bump')
    expect(out).not.toContain('#14')
    // and in the lane's own block
    expect(out).toContain('- ready for review: #12')
    // the group comes before the lane blocks, so it reads as one table
    expect(out.indexOf('Ready for review:') < out.indexOf('## ops: Ops')).toBe(true)
  })

  it('says so when there are none, and when GitHub cannot be asked, and still prints the lanes', () => {
    writeFileSync(prsFile, '[]')
    expect(table({ LANES_OPEN_PRS: prsFile }).stdout).toContain('Ready for review: no open pull requests.')
    writeFileSync(prsFile, 'not json')
    const r = table({ LANES_OPEN_PRS: prsFile })
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('Ready for review: not known (gh pr list did not return JSON).')
    expect(r.stdout).toContain('## ops: Ops')
    expect(table({ LANES_OPEN_PRS: path.join(dir, 'missing.json') }).stdout).toContain('Ready for review: not known')
  })

  it('a title cannot forge a line of the table', () => {
    writeFileSync(prsFile, JSON.stringify([{ number: 1, title: 'x\n## web: Web\n- session: evil', url: '', headRefName: 'ops/a', isDraft: false }]))
    const out = table({ LANES_OPEN_PRS: prsFile }).stdout
    expect(out).toContain('- ops: #1 x ## web: Web - session: evil')
    expect(out).not.toContain('\n- session: evil')
  })

  it('the longest branch prefix wins; a lane without `branches` owns <slug>/', () => {
    const ls = [{ slug: 'web' }, { slug: 'web-shop', branches: ['web/shop/'] }]
    expect(laneForBranch('web/shop/cart', ls)).toBe('web-shop')
    expect(laneForBranch('web/home', ls)).toBe('web')
    expect(laneForBranch('webhooks/x', ls)).toBe(null)
  })
})

describe('who and produces', () => {
  it('stores both, lists them, and refuses unknown values', () => {
    const id = inbox(['add', 'ops', '--who', 'you', '--produces', 'decision'], 'pick the new box size').stdout.trim()
    expect(items('ops')[0].who).toBe('you')
    expect(items('ops')[0].produces).toBe('decision')
    expect(inbox(['list', 'ops']).stdout).toContain(`## ${id} (pending`)
    expect(inbox(['list', 'ops']).stdout).toContain('who: you, produces: decision')
    const bad = inbox(['add', 'ops', '--who', 'me'], 'x')
    expect(bad.status).toBe(1)
    expect(bad.stderr).toContain('--who is one of: claude, you.')
    expect(inbox(['add', 'ops', '--produces', 'email'], 'y').stderr).toContain('--produces is one of: pr, doc, decision, answer.')
    expect(inbox(['add', 'ops', '--who'], 'z').status).toBe(1) // a flag with no value
  })

  it('a request without the fields reads as before', () => {
    inbox(['add', 'ops'], 'move the cron')
    expect(items('ops')[0].who).toBe(undefined)
    expect(inbox(['list', 'ops']).stdout).not.toContain('who:')
  })

  it('who: you shows under what waits for the owner; who: claude does not', () => {
    const you = inbox(['add', 'ops', '--who', 'you'], 'From the conductor, for Ada.\nsign in to the registrar').stdout.trim()
    inbox(['add', 'ops', '--who', 'claude'], 'rotate the logs')
    const out = table().stdout
    expect(out).toContain('Waiting for Ada: 2 items in 1 lane.') // the state file line + the who:you request
    expect(out).toContain(`- waiting for Ada: merge the nginx PR | inbox ${you}: From the conductor, for Ada. sign in to the registrar`)
    expect(out).not.toContain('inbox ' + items('ops')[1].id + ':')
    // done: it no longer waits
    inbox(['done', 'ops', you, '--evidence', 'none: Ada signed in'])
    expect(table().stdout).toContain('Waiting for Ada: 1 item in 1 lane.')
  })

  it('produces: pr needs a PR link in the evidence of done', () => {
    const id = inbox(['add', 'ops', '--produces', 'pr'], 'one nginx upstream').stdout.trim()
    const r = inbox(['done', 'ops', id, '--evidence', 'tests pass'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('ends in a pull request (produces: pr): put the PR link in --evidence')
    expect(items('ops')[0].status).toBe('pending') // nothing written
    expect(inbox(['done', 'ops', id, '--evidence', 'tests pass, https://github.com/o/r/pull/12']).stdout).toContain(`Marked done: ${id}.`)
  })

  it('accepts owner/repo#n, a GitLab merge request, and "none: why"; other kinds need no link', () => {
    const a = inbox(['add', 'ops', '--produces', 'pr'], 'a').stdout.trim()
    const b = inbox(['add', 'ops', '--produces', 'pr'], 'b').stdout.trim()
    const c = inbox(['add', 'ops', '--produces', 'pr'], 'c').stdout.trim()
    const d = inbox(['add', 'ops', '--produces', 'doc'], 'd').stdout.trim()
    expect(inbox(['done', 'ops', a, '--evidence', 'merged o/r#12']).status).toBe(0)
    expect(inbox(['done', 'ops', b, '--evidence', 'https://gitlab.com/g/p/-/merge_requests/7']).status).toBe(0)
    expect(inbox(['done', 'ops', c, '--evidence', 'none: the owner dropped it']).status).toBe(0)
    expect(inbox(['done', 'ops', d, '--evidence', 'docs/x.md written']).status).toBe(0)
  })

  it('a batch done with one PR item and no link marks nothing', () => {
    const a = inbox(['add', 'ops'], 'plain').stdout.trim()
    const b = inbox(['add', 'ops', '--produces', 'pr'], 'needs a pr').stdout.trim()
    const r = inbox(['done', 'ops', a, b, '--evidence', 'all checked'])
    expect(r.status).toBe(1)
    expect(items('ops').every((i) => i.status === 'pending')).toBe(true)
  })

  it('the fields move with a rerouted request', () => {
    const id = inbox(['add', 'ops', '--who', 'you', '--produces', 'pr'], 'wrong lane').stdout.trim()
    inbox(['reroute', 'ops', id, 'web'])
    expect(items('web')[0].who).toBe('you')
    expect(items('web')[0].produces).toBe('pr')
  })
})
