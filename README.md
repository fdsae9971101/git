# Local Codex Tools

This repository keeps local Codex skills, AdsPower automation notes, and helper
runtime files used on this machine.

## Contents

- `d-drive-skills/bumble-adspower-auto-reply/` - the tracked source copy of the
  Bumble/Tinder AdsPower auto-reply skill.
- `d-drive-skills/chat-record-reply-assistant/` - the tracked source copy of the
  manual chat-log organization and reply drafting skill.
- `docs/` - design notes and implementation plans, including the AdsPower MCP
  workflow draft.
- `scripts/adspower_cdp.js` - the tracked source copy of the AdsPower CDP helper
  script used for guarded browser automation.
- `skills/.system/` - local copies of system skills used for reference.
- `.local-mcp/` - local MCP package installs. This is machine-local and ignored.
- `tools/` - local tool runtimes, such as the portable Node.js install. Ignored.
- `downloads/` - temporary installers and download logs. Ignored.

## Bumble AdsPower Skill

The installed skill currently lives at:

```text
D:\Codex\.codex\skills\bumble-adspower-auto-reply
```

The tracked source copy lives at:

```text
.\d-drive-skills\bumble-adspower-auto-reply
```

When updating the skill, keep the non-private rule files in sync:

- `SKILL.md`
- `TINDER_RULES.md`
- `agents/openai.yaml`
- `CONFIG.example.md`

Do not sync real private config blindly. `CONFIG.md` is intentionally ignored
because it can contain account, phone, proxy, or persona-specific data.

## AdsPower MCP Plan

The current design draft is:

```text
docs/bumble-adspower-mcp-design.md
```

The preferred direction is:

1. Use AdsPower MCP for profile discovery and browser connection.
2. Use `D:\Codex\adspower_cdp.js` for guarded Bumble scanning, opening,
   sending, and verification.
3. Keep page-mutating actions sequential for each Bumble page.
4. Use direct MCP page actions only for diagnostics unless explicitly testing
   MCP behavior.

The tracked source copy of that helper script is:

```text
scripts/adspower_cdp.js
```

When changing the runtime copy under `D:\Codex`, sync it back here before
committing.

## Local Tooling

This machine has a portable Node.js runtime at:

```text
tools/node-v24.16.0-win-x64
```

Keep it until a global `node` and `npm` are available from the command line.
The original installers in `downloads/` are safe to delete after extraction.

## Git Hygiene

Before committing, check:

```powershell
git status --short
git diff --cached --stat
```

Make sure ignored/private files stay out of commits:

- `d-drive-skills/**/CONFIG.md`
- `.local-mcp/`
- `downloads/`
- `tools/`
- `node_modules/`
- `.env*`
- private keys, tokens, and secret files

Useful commit style:

```text
Sync installed Bumble AdsPower skill rules
Document AdsPower MCP workflow and ignore local tooling
```
