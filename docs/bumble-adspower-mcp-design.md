# Bumble AdsPower Skill: MCP Design Draft

This note turns the current `bumble-adspower-auto-reply` skill into a cleaner
split between:

- `skill`: policy, persona, prompting, sequencing
- `MCP tools`: concrete local actions

## Why MCP fits this skill

This workflow is stateful and local:

- read local `CONFIG.md`
- call AdsPower Local API
- inspect browser pages through CDP
- open a specific conversation
- verify the selected row before sending
- confirm the message actually sent

That makes it a better fit for MCP than a plain remote API. The model should
not hand-build these steps every time.

## Recommended split

Keep these in the skill:

- safety rules
- persona rules
- WhatsApp handoff timing
- skip and ambiguity policy
- reply drafting guidance
- reporting format

Move these into MCP tools:

- profile discovery
- page discovery
- contact scanning
- conversation opening
- conversation reading
- duplicate-reply detection
- guarded sending
- send verification

## Tool set

### 1. `adspower_list_active_profiles`

Purpose: read AdsPower local-active data and return active profiles.

Input:

```json
{}
```

Output:

```json
{
  "profiles": [
    {
      "userId": "k1bx7tr0",
      "debugPort": 50391,
      "status": "active"
    }
  ]
}
```

### 2. `adspower_list_profile_pages`

Purpose: list CDP pages for one AdsPower profile and identify Bumble/Tinder
targets.

Input:

```json
{
  "userId": "k1bx7tr0"
}
```

Output:

```json
{
  "pages": [
    {
      "pageWsUrl": "ws://127.0.0.1:50391/devtools/page/123",
      "url": "https://bumble.com/app/connections",
      "app": "bumble",
      "isTarget": true
    }
  ]
}
```

### 3. `datingapp_scan_pending_contacts`

Purpose: inspect the left conversation list and return normalized pending
contacts.

Input:

```json
{
  "pageWsUrl": "ws://127.0.0.1:50391/devtools/page/123",
  "app": "bumble"
}
```

Output:

```json
{
  "contacts": [
    {
      "index": 4,
      "name": "Patricia",
      "preview": "Your move",
      "latestMarker": "today",
      "selected": false,
      "pending": true
    }
  ]
}
```

### 4. `datingapp_open_conversation`

Purpose: open a contact and return the stable guard identity used for later
send verification.

Input:

```json
{
  "pageWsUrl": "ws://127.0.0.1:50391/devtools/page/123",
  "app": "bumble",
  "contactIndex": 4
}
```

Output:

```json
{
  "opened": true,
  "guard": {
    "rowName": "Patricia",
    "rowPreview": "Your move"
  }
}
```

### 5. `datingapp_read_conversation`

Purpose: read normalized recent messages and extract send-safety signals.

Input:

```json
{
  "pageWsUrl": "ws://127.0.0.1:50391/devtools/page/123",
  "app": "bumble",
  "messageLimit": 20
}
```

Output:

```json
{
  "messages": [
    {
      "direction": "in",
      "text": "How is your weekend going?",
      "timestampLabel": "today"
    }
  ],
  "signals": {
    "latestDirection": "in",
    "hasPhoneNumber": false,
    "hasWhatsappMention": false,
    "isTodaySafe": true,
    "looksAlreadyReplied": false
  }
}
```

### 6. `datingapp_evaluate_contact_state`

Purpose: deterministic guardrail layer that classifies whether the model should
reply, skip, or ask for review.

Input:

```json
{
  "contact": {
    "name": "Patricia",
    "preview": "Your move"
  },
  "signals": {
    "hasPhoneNumber": false,
    "hasWhatsappMention": false,
    "isTodaySafe": true,
    "looksAlreadyReplied": false
  },
  "skipList": ["JoBaKi"]
}
```

Output:

```json
{
  "decision": "reply",
  "reason": "Pending incoming message from today with no handoff or duplicate risk."
}
```

Note: this tool can also live inside the skill at first. It is useful as MCP
only if we want repeatable machine decisions before prompting the model.

### 7. `datingapp_send_reply_guarded`

Purpose: insert text, send it, and verify both selected contact and final send.

Input:

```json
{
  "pageWsUrl": "ws://127.0.0.1:50391/devtools/page/123",
  "app": "bumble",
  "reply": "Suena bien, yo llevo un finde tranquilo. Y tu que tal?",
  "guard": {
    "rowName": "Patricia",
    "rowPreview": "Your move"
  }
}
```

Output:

```json
{
  "sent": true,
  "verified": true,
  "finalState": {
    "textareaEmpty": true,
    "lastOutgoingStartsWith": "Suena bien"
  }
}
```

### 8. `datingapp_generate_run_report`

Purpose: normalize results into one report payload the skill can present to the
user.

Input:

```json
{
  "results": [
    {
      "profile": "k1bx7tr0",
      "contact": "Patricia",
      "decision": "skip",
      "reason": "Skip list"
    }
  ]
}
```

Output:

```json
{
  "summary": {
    "sentCount": 0,
    "skippedCount": 1,
    "failureCount": 0
  },
  "text": "No actionable messages. Patricia was skipped by profile rules."
}
```

## Suggested runtime flow

1. Skill reads `CONFIG.md` and `TINDER_RULES.md`.
2. Skill calls `adspower_list_active_profiles`.
3. Skill picks supported profiles and calls `adspower_list_profile_pages`.
4. Skill calls `datingapp_scan_pending_contacts`.
5. For each candidate, skill calls `datingapp_open_conversation`.
6. Skill calls `datingapp_read_conversation`.
7. Tool or skill decides `reply` / `skip` / `review`.
8. Skill drafts the reply text.
9. Skill calls `datingapp_send_reply_guarded`.
10. Skill calls `datingapp_generate_run_report`.

## Privacy boundary

Do not expose raw private config in tool output unless needed. Better pattern:

- MCP reads `CONFIG.md` locally
- returns only the profile data needed for the current run
- never logs raw phone numbers or secrets in normal tool responses

Good:

```json
{
  "myPhoneAvailable": true,
  "sharePhoneRule": "only_when_user_is_receptive"
}
```

Avoid:

```json
{
  "myPhone": "+34xxxxxxxxx"
}
```

## First version to build

If we want the smallest useful MCP server, build only these first:

- `adspower_list_active_profiles`
- `adspower_list_profile_pages`
- `datingapp_scan_pending_contacts`
- `datingapp_open_conversation`
- `datingapp_read_conversation`
- `datingapp_send_reply_guarded`

That is enough to let the skill keep the smart parts while MCP handles the
fragile browser actions.

