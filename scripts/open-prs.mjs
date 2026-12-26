/**
 * Open pull requests for the conductor's "Ready for review" group (0.7.0, borrowed from the status groups of Claude
 * Code Projects). Code gives the facts: one `gh pr list` call in the project, no model. Each PR goes to the lane
 * whose branch prefix matches its head branch: `branches` in the lane's lanes.json entry (a list of prefixes, such as
 * ["local/"]), else "<slug>/". The longest prefix wins. A PR no lane matches is listed apart, never hidden.
 *
 * Env: LANES_OPEN_PRS = a JSON file in the shape of `gh pr list --json number,title,url,headRefName,isDraft` (tests),
 * or "off" (no GitHub call).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const FIELDS = 'number,title,url,headRefName,isDraft'

/** { prs: [...] } or { error: '<why>' }; never throws. Drafts are left out (not ready for review) and counted. */
export function openPrs(projectDir) {
  const src = process.env.LANES_OPEN_PRS
  if (src === 'off') return { error: 'off (LANES_OPEN_PRS=off)' }
  let raw
  try {
    raw = src
      ? readFileSync(src, 'utf8')
      : execFileSync('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', FIELDS], {
        cwd: projectDir || process.cwd(), encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'],
      })
  } catch (e) {
    return { error: e?.code === 'ENOENT' ? 'the gh command is not installed' : 'gh pr list failed (not signed in, no GitHub remote, or offline)' }
  }
  let list
  try { list = JSON.parse(raw) } catch { return { error: 'gh pr list did not return JSON' } }
  if (!Array.isArray(list)) return { error: 'gh pr list did not return a list' }
  const ok = list.filter((p) => p && Number.isInteger(p.number) && typeof p.headRefName === 'string')
  return { prs: ok.filter((p) => !p.isDraft), drafts: ok.filter((p) => p.isDraft).length }
}

/** The slug of the lane that owns a head branch, or null. */
export function laneForBranch(branch, lanes) {
  let best = null
  let bestLen = 0
  for (const l of lanes) {
    const prefixes = Array.isArray(l.branches) && l.branches.length ? l.branches : [`${l.slug}/`]
    for (const p of prefixes) {
      if (typeof p === 'string' && p && branch.startsWith(p) && p.length > bestLen) { best = l.slug; bestLen = p.length }
    }
  }
  return best
}
