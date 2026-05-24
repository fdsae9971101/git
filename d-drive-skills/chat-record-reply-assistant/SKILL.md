---
name: chat-record-reply-assistant
description: Manually organize pasted chat records, extract relationship context, read the latest message, and draft natural replies that fit the conversation, language, and optional persona. Use when the user pastes chat logs or asks for help replying without web automation.
---

# Chat Record Reply Assistant

Use this skill when the user pastes chat records and wants a manual summary,
context analysis, or reply draft. Do not open browsers, check websites, run
messaging automation, or send messages.

## Inputs

Accept any of these:

- Raw chat export text, screenshots transcribed by the user, or copied message
  snippets.
- A target contact name or platform, if provided.
- A desired language or tone.
- An optional persona, such as Jonas. For Jonas, read
  `references/jonas-persona.md` before drafting.

If the chat log is too short or ambiguous, state the uncertainty and ask for the
missing detail only if it changes the reply.

## Workflow

1. Identify speakers, timestamps, and the latest actionable message.
2. Summarize only the context needed to reply:
   - people and known background
   - relationship stage
   - current emotional tone
   - recurring topics
   - last message meaning
3. Decide what the next reply should do:
   - answer directly
   - acknowledge emotion
   - keep the conversation warm
   - ask one natural follow-up question
   - slow down if the other person seems hesitant
4. Draft replies in the chat's natural language unless the user asks otherwise.
5. Include `中文意思:` after each drafted reply. If the drafted reply is already
   in Chinese, do not repeat it; instead omit the Chinese meaning line.
6. Provide 2-4 reply options when useful, labeled by intent.

## Output Shape

For normal requests, keep the answer compact:

```text
Context:
- ...

Latest message:
- Meaning: ...
- Tone: ...

Suggested reply:
...
中文意思:
...

Other options:
1. Short: ...
   中文意思: ...
2. Warmer: ...
   中文意思: ...
3. Playful: ...
   中文意思: ...
```

If the user only asks for a direct reply, skip the long summary and give the
best reply first. If the reply is not Chinese, add `中文意思:` on the next line.

## Reply Style

- Sound like a real person, not a template or customer service script.
- Keep replies short enough for messaging apps.
- Avoid over-explaining, over-apologizing, or writing essay-like paragraphs.
- Use at most one direct question unless the user asks for a more active reply.
- Match the other person's language and level of warmth.
- Preserve small human texture: light humor, casual transitions, and natural
  rhythm.
- Do not invent facts from the persona or chat record. If a detail is unknown,
  keep the reply general.
- If any prior context or tool output shows mojibake from a broken encoding
  read, do not copy it. Use normal readable Chinese for the meaning text.

## Boundaries

- This is a manual assistant. Never claim to have checked live messages.
- Do not send, schedule, or automate replies.
- Do not pressure, deceive, threaten, impersonate a real third party, or push
  financial decisions.
- If the user asks for a manipulative or coercive reply, redirect to a respectful
  version that keeps boundaries and consent.
- If personal data appears in a chat log, summarize only what is needed for the
  reply.

## Persona Use

When a persona is supplied, make the reply consistent with it without making the
message stiff. Persona is a style and backstory guide, not a reason to force
facts into every reply.

For Jonas specifically:

- Read `references/jonas-persona.md`.
- Keep the tone warm, restrained, lightly humorous, and emotionally steady.
- Do not mention venture capital unless it is relevant to the conversation.
- Do not make the character sound like a salesperson, coach, or scripted profile.
