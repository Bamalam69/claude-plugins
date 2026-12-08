# claude-plugins

Claude Code plugins by Bamalam69, as a plugin marketplace.

## work-queue

A work queue for Claude Code, kept as a plain markdown checklist at `~/.claude/work-queue.md`.

- `/later <task>` adds a task, even while Claude is busy with something else.
- `/queue` lists the queue; `/queue pause` and `/queue resume` turn automatic pickup off and on.
- Claude gets a `queue_add` tool, so when you hand it several things at once it does the first and parks the rest.
- When Claude finishes a turn, the next waiting task starts automatically. It holds off when you interrupted the turn or Claude ended on a question.

- It bundles its own instructions: a short section in Claude's system prompt says when to queue work and how to write a queued task, so no CLAUDE.md setup is needed.

Each machine keeps its own queue file.

## Install

At the prompt of a terminal session:

```
/plugin install work-queue --marketplace Bamalam69/claude-plugins
```

From a shell:

```
claude plugin install work-queue --marketplace Bamalam69/claude-plugins
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `Bamalam69/claude-plugins`, then Add plugin.

To have every machine pick it up automatically, put this in `~/.claude/settings.json` (for example from a dotfiles repo):

```json
{
  "extraKnownMarketplaces": {
    "bamalam69-plugins": { "source": { "source": "github", "repo": "Bamalam69/claude-plugins" } }
  },
  "enabledPlugins": { "work-queue@bamalam69-plugins": true }
}
```
