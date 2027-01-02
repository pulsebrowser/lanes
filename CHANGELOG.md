# Changelog

## Updating

In Claude Code, then in a shell:

```
/plugin marketplace update lanes
claude plugin update lanes@lanes
```

Then run `/reload-plugins` in each running session, or restart it: a session keeps the hooks it loaded until then. Read the "After updating" lines of each version you skipped.

## 0.8.2 (2027-01-02)

- **`lane: <slug>` works after the text the desktop app puts first.** A session started in a worktree, or by another session with background text, gets a first turn that begins with a `<system-reminder>` worktree note and a "Background (from the session that started this one):" paragraph, then `Task:` and the prompt. The guard tested `^lane:` on the whole text, so the claim was missed and lanes.json kept the old session id (the Running lane, 2026-12-31). The guard now removes only these two app forms before it reads `lane:` or `new:`. A `lane:` inside the background text still claims nothing.

## 0.8.1 (2026-12-27)

- **Retiring a lane moves its memory folder.** `retire-lane.mjs` now moves `<slug>.memory/` (the detail files the `<slug>.memory.md` index links to) to `retired/` with the index, and `--undo` brings it back. Before, a retired lane left its detail files in the lanes folder.

## 0.8.0 (2026-12-26)

Part 2 of the borrow from [Claude Code Projects](https://code.claude.com/docs/en/claude-projects): a messaging switch per project, replies that come back to the asking chat, a memory per project, tasks that belong to a project, and a notification when a thread needs you.

- **Messaging switch.** `"accepts_messages": false` on a lane in `lanes.json`: the table says "messages: refused", and the conductor records the request in the inbox without sending it, then tells the owner to open the lane. Before, the brief failed only at send time.
- **Answers come back.** New kind `--produces answer` for a fact question. The lane finishes it with `lane-inbox.mjs done <slug> <id> --answer "<one line>"` (at most 300 characters, one id; evidence defaults to `none: question answered`). `--answer` on any other kind is refused, so work answers stay in the lane. The table shows an "Answers (last 2 days)" group. The lane may also send the conductor one line, `answer <id>: <text>`.
- **A memory file per lane.** `<lanesDir>/<slug>.memory.md`: lessons for that lane only. `lane: <slug>` names it when it exists and flags it over `laneMemory.maxChars` (new in `brain.json`, 8,000). `retire-lane.mjs` moves it with the state file.
- **Scheduled tasks belong to a lane.** New `scripts/lane-tasks.mjs add|remove|list`: records the owner lane in `tasks` (one owner per task, refused for a retired lane). The table lists a lane's tasks; `list` with no slug also names the tasks in `scheduledTasksDir` that no lane owns; `retire-lane.mjs` names the tasks still running. It never creates, stops or deletes a task.
- **Push when a lane waits.** The lanes skill: after a lane writes a "Waiting for <owner>" item, it sends one push notification (`PushNotification`, when the session has it) naming the lane and the action, so the owner learns it without opening the conductor.

**After updating:** `/reload-plugins` in each lane. Set `"accepts_messages": false` on a lane that refuses messages. Run `lane-tasks.mjs list` and give each scheduled task an owner. Moving lane lessons out of the global memory into `<slug>.memory.md` is the owner's call; nothing moves by itself.

## 0.7.0 (2026-12-26)

Borrowed from [Claude Code Projects](https://code.claude.com/docs/en/claude-projects), which groups threads by status (Ready for review, Waiting on you, ...) and gives each suggested thread a `who` and a `produces`. Lanes stay sessions with hooks: cloud threads do not run the repository's hooks, so the guards would be gone.

- **Ready for review.** `conductor-lanes.mjs` prints, above the lanes, the project's open pull requests (drafts left out), each under its lane, and in each lane's block `ready for review: #n`. A PR goes to the lane whose `branches` prefix (new optional field in `lanes.json`) or `<slug>/` matches its head branch, the longest prefix first; a PR no lane matches is listed apart. One `gh pr list` call (8 s timeout); without `gh`, signed out or offline, the group says "not known" and the rest of the table prints. New module `scripts/open-prs.mjs`. `LANES_OPEN_PRS` names a JSON file instead of the call, or `off`.
- **`who` and `produces` on inbox requests.** `lane-inbox.mjs add ... --who claude|you --produces pr|doc|decision`, both optional; other values are refused. A pending `who: you` request counts in the table's "Waiting for <owner>" line and total. A `produces: pr` request is marked done only with a PR link in `--evidence` (`https://.../pull/<n>`, `.../merge_requests/<n>`, `owner/repo#<n>`) or `none: <why>`; otherwise `done` writes nothing, for every id of the call. Both fields move with `reroute`, and `list` shows them. Requests written before still read.
- The conductor skill sets both fields on every request and answers "what do you need from me?" with the Ready for review group first.

**After updating:** run `/reload-plugins` in the conductor. Add `branches` to a lane in `lanes.json` when its PR branches do not start with `<slug>/` (for example `"branches": ["local/"]`); until then those PRs show under "no lane".

## 0.6.1 (2026-11-17)

From Anthropic's [How the Claude Code team thinks about verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/): if a change can modify the check that judges it, the check is broken; stamp every commit with how it was verified, "none" included; give a gate the modes off, observe and enforce; let a session through after a gate blocked it twice; after three failed fix rounds, bring in a human.

- **The checker cannot edit its own rules.** The guards read `brain.json` and the covered-files list from the base branch too (origin's default branch, else `origin/<protectedBranch>`, else the local branch), and the stricter value wins: both covered lists, both protected branches, the stricter mode. Before, a commit that dropped a file from the list, deleted the list or pointed `secondReader.coveredFiles` elsewhere passed the second reader in that same commit, and editing `protectedBranch` in the working tree opened main to a push. A commit that changes `brain.json` or a covered list now needs a `Second-Reader:` line ("guard rules"). A base with no `brain.json` has the default rules; every base that exists (origin's default branch, `origin/main`, `origin/<each protected branch>`) is read and the strictest wins; a local branch counts only without an origin. New module `scripts/rules.mjs`.
- **A `Verified:` line on every commit** (`scripts/verified-guard.mjs`, a new PreToolUse hook): `Verified: tests (...)`, `app`, `tla`, `second-reader`, or `none (why)`; kinds in `verified.kinds`. It starts in observe mode. `lane-report.mjs` counts the commits of the window by kind.
- **Guard modes** in `brain.json`: `guards.<lane|lanePr|mainPush|secondReader|verified>` is `off`, `observe` or `enforce`; the four guards from before stay on `enforce`. Every decision is a line in `guards.log` (default `<lanesDir>/guard-log.jsonl`, reasons only, never the command), counted by `lane-report.mjs`. A commit gate that blocked one session `guards.letThroughAfter` times in a row (2; a commit it passed starts the count again, and blocks older than an hour do not count) lets the next try through, warns the user and tells the agent to say so; the push, PR and lane guards never let through.
- **`done` needs evidence:** `lane-inbox.mjs done <slug> <id> --evidence "<test output, a screenshot path, a log, or none: why>"`. The report's new `checked` column counts the finished requests with a check. The lanes skill adds: say what was run on every commit, and stop and ask the owner after three failed fix rounds.
- The commit parsing of the second reader moved to `scripts/commit-parse.mjs`, so both commit gates read a commit the same way. A rename now counts as its old path too (`--no-renames`): before, `git mv` moved a covered file out of coverage with no read. A reused message (`--amend --no-edit`, `-C`) never counts as this commit's line.
- Two fresh reads found 15 issues in the drafts. Among them: a base with no `brain.json` let a working-tree file turn the gates off; the working tree's `protectedBranch` chose the base, so a decoy origin branch could judge the change (now every base that exists is read, and the strictest wins); an amend reused an old `Second-Reader:` line; blocks from days before counted toward the let-through; the `Verified:` gate read "git commit" in a PR body as a commit. Each fix has a test, and each test was shown to fail with its fix undone.

**After updating:** run `/reload-plugins` in each session. Then `done` needs `--evidence`, and commits are asked for a `Verified:` line (logged, not stopped). After a week or two, read the `would-block` lines of the guard log; set `"guards": { "verified": "enforce" }` on the base branch when they are right. A commit that edits `brain.json` or the covered list now needs a second read.

## 0.6.0 (2026-11-17)

From Anthropic's [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop): each handoff that summarizes loses detail (the "telephone game"); a full handoff is right when the agent must talk to the user; measure, change one thing at a time, keep what holds up.

- **The conductor routes; it does not relay.** It records the request, sends the brief and gives the owner a link to the lane session, where the lane answers. Before, each answer went through two summaries: the lane's note to the conductor, then the conductor's rewrite. The lane now writes to the conductor only when the routing changes (`not my lane`, `blocked on <lane>`), and the conductor quotes a lane's answer only when the owner asks. A message from another session still approves nothing.
- **Routing is measured.** Inbox items record the lane chosen, the hops, reroutes, the time of the lane's first answer and of done, and how many times the work was redone. New `lane-inbox.mjs` commands: `answered`, `reroute <slug> <id> <to-slug>`, `redone`. Items written before 0.6.0 still read.
- **`scripts/lane-report.mjs [--days N] [--json]`** prints these per lane, with the count beside each figure, plus the share of requests the first lane kept. Decide lane merges or splits on weeks of data, not on a few requests.
- A move is safe under races: `reroute` first closes the request in the old lane under that lane's lock, then adds it to the new one, and puts it back if the new lane refuses. So a request is never open in two lanes at once, and never in none. A request moved back to a lane it left gets a new id there (`<id>.h<hops>`); after four lanes the owner decides; a retired lane's pending requests can be moved out. A second read found these and five more cases; each fix has a test that fails on the code before it.
- Done and moved inbox items are now kept `inbox.keepDays` days (default 60, new in `brain.json`) so the report has data; they were dropped after `stateFile.doneDays` (7).

**After updating:** run `/reload-plugins` in the conductor and in each lane, so the conductor stops relaying and the lanes mark `answered` and `done`. Nothing else to do: old inbox items still read.

## 0.5.0 (2026-11-14)

Ideas from Anthropic's article [Building always-on agents](https://claude.com/resources/articles/building-always-on-agents) (an event inbox, timers the agent sets for itself, approvals as requests that wait, store only what cannot be looked up), kept to what one owner on one machine needs. No scheduler and no runs nobody watches: every part is code, with no model call.

- **A lane inbox.** `scripts/lane-inbox.mjs add|list|done`. The conductor writes each brief to `<lanesDir>/<slug>.inbox.json` BEFORE it sends it. Before, a brief lived only in the message: a send that was held, or one to a session that was stopped, cleared or replaced, was lost. The lane guard names new requests once (`<slug>.seen.json` holds what was shown): on the lane's next message in the desktop app, at the next `lane: <slug>` in the terminal; the lane marks each one done, and the same request added twice (a retry) is kept once. Writes hold a lock, re-check under it that the lane is not retired (retiring moves the inbox under the same lock), and never replace a file they could not read; done items are dropped after `stateFile.doneDays`. The conductor writes the brief to a file first and passes `--file`: a brief pasted into a heredoc could end it and run a line as a command.
- **What waits for the owner, in one place.** The conductor's table lists each lane's "Waiting for <owner>" bullets, its due follow-ups and its pending requests, with totals at the top. A lane writes each approval it needs there with its link.
- **Follow-ups.** `(due YYYY-MM-DD)` in a state-file bullet. When the date comes, the status line adds `, 1 due` (and `, inbox 2` for pending requests), the table lists it, and the lane guard names it once, as for the inbox.
- **A link, not a copy:** the template and the trim note say that a fact git, a PR or the docs already hold is a link in the state file.
- Retiring a lane moves its inbox with its state file and names the requests still pending. The lock code of the claim and of retire-lane is now one module, `scripts/lock.mjs`.

Not taken from the article, on purpose: a scheduler that wakes lanes (each wake costs a model turn), and splitting the state file into an index plus files read on demand (not worth it under the 12,000-character cap).

**After updating:** nothing to do. After `/reload-plugins`, the conductor adds each brief to the lane's inbox first, and in the desktop app a lane is told about it on its next message. To set a follow-up, add `(due YYYY-MM-DD)` to a bullet.

## 0.4.1 (2026-11-14)

- **Retire a lane.** `scripts/retire-lane.mjs <slug>` marks the entry `"retired": "<date>"`, clears its session id and moves its state file to `<lanesDir>/retired/` (`--undo` brings it back). The lane guard, the conductor's routing table and the status line skip retired lanes, and `lane: <slug>` on a retired lane says so instead of claiming it. Before, a lane that was no longer needed kept matching new sessions to its (often archived) session, and the conductor kept routing to it.
- The README heading "Lanes are never archived" read as "you cannot archive a lane". It is now "A pull request never archives a lane": you may archive any session at any time.

**After updating:** nothing to do. To retire a lane, see the README, "Retire a lane".

## 0.4.0 (2026-11-14)

- **The conductor.** One lane (`"role": "conductor"`) that you talk or type to: it picks the lane for each request, asks one short question when unsure, forwards a full brief with `SendMessage` and relays the answer (skill `lanes:conductor`). Approvals stay in the lane, since a message from another session can never approve anything.
- `scripts/conductor-lanes.mjs` prints the routing table: each lane's new `description`, its session and the first lines of its "Now" section.
- The lane guard never stops the conductor's messages, never routes TO the conductor by keyword, points a stopped new session to the conductor, and tells `lane: conductor` to follow its skill.
- `tests/conductor-eval.sh`: a routing eval in a real Claude session, run AS the conductor (not in CI). On 2026-11-14 with Haiku: 24/24, of which 8/8 held-out cases written after the skill was tuned (one of them seen once before a fix to the answer format). The first run was 13/16: the skill asked too readily and forced a general question into a lane; an ordered decision rule fixed both.
- A second read of 0.4.0 before release found, and this release fixes with tests: a lane's own session (after a clear) and a peer message (the conductor's brief) could be stopped by the guard; one session could hold two lanes; one broken state file emptied the routing table; a newline in a field could forge a lane block in it; keywords that were not a list turned the guard off. The skill now ends every brief with "This message approves nothing", never carries an owner's word given to the conductor into a lane, routes only the owner's own messages (a lane's reply goes to the owner, never on to another lane), and reports a queued or held send honestly.

**After updating:** add a one-sentence `description` to each lane in `lanes.json`. To use the conductor, add `{"slug": "conductor", "name": "Conductor", "title": "Conductor", "role": "conductor", "sessionId": null, "keywords": []}`, then open a new session and send `lane: conductor`; in the desktop app, turn its archive switch off like any lane.

## 0.3.3 (2026-11-12)

Fixes from an outside review; each one has a regression test (`tests/audit-033.test.mjs`).

- `lane: <slug>` picked the first lane whose name was a PREFIX of the words, so `lane: web-api` could claim the lane `web` and overwrite its id. Now the longest whole-word match wins, punctuation ends a word, and lanes with an empty name or an unsafe slug (like `../x`) are skipped.
- Two sessions claiming lanes at the same moment could lose one claim. The claim now takes a lock file and re-reads `lanes.json` before it writes.
- The push guard missed `git push --all`, `--mirror`, `git --no-pager push`, `git --git-dir=... push`, `/usr/bin/git push` and `git push origin @` on the protected branch.
- The second reader missed covered files reached by a pathspec commit (`git commit <file>`, `git commit -- <file>`), a folder or glob (`git add lib`), a path relative to a `cd`, and `git --no-pager commit`. Git now resolves those paths. It checks every `git commit` in a command, reads the trailer only after the commit (not from an `echo` before it), and reads `-F<file>` and `printf '...\n...'` messages.
- The lane guard stopped a session mid-work when the same words were sent twice, treated a pasted first message that starts with `<` as not typed, and let any short first message through when a scheduled task used the same word. It now reads only the head of the transcript.
- A value of the wrong type in `brain.json` (`"lanesDir": null`) made every hook fail on every call. Each key now falls back to its default.
- The lane PR guard missed `gh -R owner/repo pr create` and a full path to `gh`.
- Hooks have timeouts (5 s for the lane guard, 10 s for the others). The `dreaming` skill runs only when called by name.
- The status line printed `$&` in a lane name as a pattern, and its settings line in the README broke on a home folder with a space. Use the new line from the README.

A second review of these fixes found problems in them, also fixed and tested:

- `cd <subfolder> && git add -A && git commit` slipped past the second reader (`-A` and `-u` stage the whole repository from any folder), and so did `git commit -am <msg>` when the message looked like a path. One bad pathspec no longer skips the whole check.
- A trailer after the commit (`git commit -m x && echo "Second-Reader: y"`) or in a later commit counted. Now only the commit's own text and its heredoc or `-F` file count.
- Some option patterns could match two ways, so a long run of `--repo=x` or `--git-dir=x` took seconds to check (over the hook timeout). Each option now matches one way: 5,000 options take about 1 ms.
- Two waiters could both take over a stale lock; a lock is now renamed away (only one rename wins) and released only by its owner.
- A session that opens with a system note before the typed brief, a lane name with punctuation, and a slug with a dot now work.
- New: `tests/oracle.test.mjs` runs about 1,000 generated push and commit commands for real and checks each verdict against what git did (0 misses), in CI as its own job.
- README: what the guards are and are not (guard rails for an honest agent, not a security boundary).
- The `second-reader` skill, from what this review taught: the reader RUNS a failing input when it can; each fixed finding gets a test that fails on the old code; and when findings changed code, the fix diff gets one more fresh read.

**After updating:** if you use the status line, replace your `statusLine` command with the one in the README.

## 0.3.2 (2026-11-12)

- **Lanes are never archived, for real.** The Claude desktop app archives a session when a PR it touched closes, through a switch it copies into each session, `auto_archive_on_close`. Unbinding the PR does not change that switch, so the advice in 0.1.0 to 0.3.1 ("add `# lane-pr: unbind`, then unbind the PR") did not protect a lane. The lane PR guard and the `lanes` skill now name the switch.
- New comment `# lane-pr: ok` lets a lane whose switch is off open a PR. `# lane-pr: unbind` still passes.
- `lane: <slug>` in the desktop app now writes the session's id into `lanes.json`. No more copying ids by hand, and a replaced session no longer leaves a stale id that the guard points to.
- `lane: <slug>` reminds the model to check the switch.

**After updating:** in each lane session in the desktop app, turn the switch off once: ask the session to call `mcp__ccd_pr__get_status` and, if `auto_archive_on_close` is true, `mcp__ccd_pr__set_monitor` with `{"auto_archive_on_close": false}`. Only the session can change its own switch, and in auto mode you approve it in that session. No PR needs to be bound. Then send `lane: <slug>` once so the lane claims its id.

## 0.3.1 (2026-11-12)

- The state file cap is in **characters** (`stateFile.maxChars`, 12,000, about 3,000 tokens), not lines. A line cap is dodged by merging bullets into one long line.
- Bullets over `stateFile.maxBulletChars` (300) are counted in the trim note: one fact per bullet.

**After updating:** if you set `stateFile.maxLines` in 0.3.0, replace it with `maxChars`; `maxLines` is no longer read.

## 0.3.0 (2026-11-12)

- State files have a fixed shape: Now, Waiting for the owner, Decisions to keep (dated, with the why), **Done this week** (`- YYYY-MM-DD: ...`), Where things are. Each update rewrites the file; nothing is appended.
- **Trim on clear:** on `lane: <slug>`, the lane guard tells the model to trim the state file before new work, and names Done items older than `stateFile.doneDays` (7) and a file over the cap.
- The status line flags a state file over the cap.

**After updating:** existing state files still work. They take the new shape at their next `lane: <slug>`, or ask each lane to rewrite its file from [`templates/lane-state.md`](templates/lane-state.md). Done items are found only in a section whose title starts with "Done".

## 0.2.0 (2026-11-12)

- A status line that shows which lane a session is (`scripts/statusline.mjs`). A plugin cannot set the status line, so it is one line in your settings: see the README, "Status line".

## 0.1.0 (2026-11-11)

- First release: the lane guard, the lane PR guard, the second reader, the protected-branch push guard, and the `lanes`, `second-reader` and `dreaming` skills.
