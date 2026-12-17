# Product

> Written without an interview: the user asked for the M1 web work to proceed without confirmation. Every fact below came from `kb/plans/2026-09-28-mvp-prd.md` and `kb/plans/2026-09-28-m1-web.md`, and has since been brought up to the product as it stands (`kb/docs/web/`); lines marked *(inferred)* are my reading of those documents, not something the user said.

## Platform

web

## Users

One person: a developer who runs Claude Code and Codex on their own Macs and pushes several tasks forward at once. They are away from the terminal most of the time and reach Vibench from a phone, through the hosted web app (`app.vibench.dev`), which talks to their Mac over an end-to-end encrypted tunnel through a relay; on the Mac itself, its own page. Single user, no teams, no roles.

The job: see what needs them, make a decision, start the next task, without sitting in front of a terminal. *(inferred)* Visits are short and frequent, from a phone held in one hand, with occasional longer reads of what claude wrote.

## Product Purpose

Vibench organises the agent sessions on the user's Macs as projects and issues. An issue is a task; its description is the first message, sent to the agent exactly as written. An issue goes through sessions in turn (planning, execution, Code Review, verification, a merge, ones the user adds). The web shows each session as a readable timeline (the agent's text, tool calls folded into turns, the user's messages), and lets the user send more, interrupt, resume and retry.

Success: from a phone, see what waits, answer it (a question, a plan, a verdict), and start the next task; watch a session update live, send a message, interrupt, resume.

## Positioning

The agent runs on the user's own machine; Vibench is a remote control and a reading surface for it, not a hosted agent. What the user writes reaches the agent unaltered; errors from the agent or the machine are shown in their raw text.

## Operating Context

- Server (Hono + SQLite) holds all data and logic; a Dispatcher on each Mac drives claude or codex. The web talks only to the Server: HTTP under `/api` and a push channel (SSE), through the tunnel on the hosted page.
- A session keeps running after a turn ends. Whether the agent is working (`busy`) and whether the process is alive (`status`) are separate facts and both matter.
- The home page gathers what waits on the user across projects, what is at work, recent issues, projects, and devices with their quota; on a desktop the Workbench lays the same issues side by side. Web Push tells the phone when something waits, and a side agent finds the summary a session wrote.

## Capabilities and Constraints

- Scope: login (a password on the Mac, a passkey on the hosted page), projects, issues (draft or start, preview of the exact text sent), the issue page with its sessions and their timelines, messages, interrupt, resume, retry, new sessions from templates, editable prompts.
- claude's questions are answered and its plans reviewed in the page: annotations sent back, or the plan executed in a new session. Code Review and verification can follow the work as sessions of their own.
- An issue runs in the project directory or in a worktree of its own, which a merge session merges back; a sub-device can run it, with the code fetched from the master.
- Interface language: Chinese. Mobile first (390 px); the desktop has the Workbench.
- Unknown values from the server (error codes, item kinds, states) must render with a generic style, never break the page.

## Brand Commitments

Name: Vibench. No logo or typeface has been set by the user; the palette and type are the signal-box design of `DESIGN.md`, the home-screen icon `icons/icon.svg`. Voice: plain, factual Chinese; say what happened and what the user can do.

## Evidence on Hand

No outside users, screenshots or testimonials: the one user is the developer. Sample data lives in the Storybook stories (`apps/web/src/storybook/`) and is synthetic.

## Product Principles

1. What the user wrote is sacred: shown and sent exactly as written.
2. State is honest: show whether the agent is working, idle or gone, and raw error text, rather than a reassuring summary.
3. The phone is the primary device: one-hand reach, short visits, nothing that needs a hover.
4. The timeline is for reading: the agent's prose gets room, machinery (tool calls, system lines) stays compact until asked for.
5. *(inferred)* Calm by default, loud only when the user is needed.
