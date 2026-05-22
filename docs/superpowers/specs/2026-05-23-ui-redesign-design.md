# UI Redesign — AI 招聘助手

**Date:** 2026-05-23
**Status:** Approved for implementation

---

## Overview

Redesign the current single-column chat UI into a two-column workspace that supports the full AI recruitment workflow: JD input, resume upload, parsing, scoring, ranking, report, and interview questions — without overwhelming the user with information all at once.

The guiding principle: **progressive disclosure**. Show only what's relevant to the current step. The results panel reveals content as the AI works through each phase.

---

## Layout

### Two-column split

```
┌─────────────────────┬──────────────────────────────┐
│   Left (42%)        │   Right (58%)                │
│   Chat column       │   Results column             │
└─────────────────────┴──────────────────────────────┘
```

Both columns are full-height (`h-screen`). The split is fixed (no drag-to-resize needed for this scope).

---

## Left Column — Chat

### Config area (collapsible)

- **Default state:** collapsed — shows a single summary line: `⚙ 配置 · 3份简历 · JD已输入  ▼展开`
- **Expanded state:** a two-column grid with:
  - Left cell: JD textarea (paste or type the job description)
  - Right cell: file upload zone (drag-and-drop or click; accepts PDF/DOCX)
  - Below grid: file chips showing uploaded filenames with a checkmark
  - Full-width "开始分析 →" button at the bottom
- The config area collapses automatically after the user clicks "开始分析"

### Chat messages

- Standard chat bubble layout: user bubbles right (indigo), AI bubbles left (light gray)
- Supports markdown-style line breaks in AI responses
- Auto-scrolls to the latest message
- Shows animated typing indicator (three bouncing dots) while AI is responding
- Quick-start prompts shown on empty state (no messages yet), same as current design

### Input bar

- Textarea (3 rows), Enter to send, Shift+Enter for newline
- Send button disabled while AI is responding
- Placeholder: `继续追问，例如：为什么张三排第一？`

---

## Right Column — Results (step-by-step)

### Progress steps

A horizontal step bar fixed at the top of the right column:

```
① 解析 JD  →  ② 解析简历  →  ③ 综合排名  →  ④ 详情 & 报告
```

- Steps turn green (✓) as each phase completes
- Active step is highlighted in indigo with bold text
- Future steps are grayed out
- The content area below only shows content relevant to the **current active step**

### Step 1 — 解析 JD

Shown while the AI is reading and parsing the job description.

Content: A loading spinner + text like `正在识别岗位要求…`, then transitions to a list of extracted skills/requirements once done (e.g. `Python · 分布式系统 · 系统设计 · 5年以上经验`).

### Step 2 — 解析简历

Shown while the AI processes each resume file.

Content: A progress list showing each candidate's name and parse status (loading → done). E.g.:
```
📄 张三_简历.pdf   ✓ 已解析
📄 李四_简历.pdf   ⏳ 解析中…
📄 王五_简历.pdf   — 等待中
```

### Step 3 — 综合排名

Shown once all resumes are parsed and scored.

Content: A podium-style ranking visualization:
- Three columns representing 1st/2nd/3rd place
- Each column has: medal emoji, candidate name, score, and a vertical bar whose height reflects the relative score
- Below the podium: a simple ranked list with horizontal score bars for all candidates
- Clicking a candidate advances to Step 4 and focuses on that person

### Step 4 — 详情 & 报告

Shown after the user clicks a candidate in Step 3 (or when the AI finishes generating the full report).

Content (vertically scrollable, no tabs):

1. **Candidate switcher** — three pill tabs at the top (`张三 · 李四 · 王五`), clicking switches the panel to show that person. The top-ranked candidate is selected by default when entering this step.
2. **Score ring + skill bars** — circular ring showing the overall score (SVG), beside it a list of skill dimensions with horizontal gradient bars and percentage labels
3. **Analysis report** — short prose paragraph with color-coded strength/weakness labels
4. **Recommended interview questions** — numbered list of 3 questions tailored to the candidate and JD

---

## Color & Typography

- Primary: `#6366f1` (indigo-500) — buttons, active states, scores, highlights
- Gradient: `linear-gradient(90deg, #6366f1, #818cf8)` — score bars, ring stroke
- Background: `#f8faff` — results column background
- Card background: `white` with `border: 1px solid #e2e8f0`
- Body text: `#374151`
- Muted text: `#94a3b8`
- Success (steps done): `#22c55e`
- Font: system-ui / Geist Sans (already in project)

---

## Empty State

When no analysis has been run yet, the right column shows a centered empty state:

```
       🎯

  上传简历并输入 JD
  点击「开始分析」后
  结果将在这里逐步呈现
```

---

## What Is Out of Scope

- Drag-to-resize the column split
- Dark mode
- Mobile / responsive layout
- Saving or exporting reports
- Authentication / user accounts
- Backend / API changes (UI-only redesign)

---

## Dependencies to Add

- **Recharts** — for the score ring (RadialBarChart or custom SVG) and skill visualization. Alternatively, the ring can be hand-coded in SVG and the skill bars in plain CSS, avoiding a new dependency entirely.

Recommendation: implement the score ring as inline SVG and skill bars as CSS — zero new dependencies, easier to control styling.

---

## Component Breakdown

| Component | File | Notes |
|---|---|---|
| Page shell | `app/page.tsx` | Replace current layout with two-column flex |
| Config area | `app/components/ConfigPanel.tsx` | Collapsible; holds JD textarea + file upload |
| Chat column | `app/components/ChatColumn.tsx` | Messages + input bar |
| Results column | `app/components/ResultsColumn.tsx` | Step bar + step content switcher |
| Step: JD parsing | `app/components/steps/StepJD.tsx` | Skill tag list |
| Step: Resume parsing | `app/components/steps/StepResumes.tsx` | Per-file status list |
| Step: Ranking | `app/components/steps/StepRanking.tsx` | Podium + rank list |
| Step: Detail | `app/components/steps/StepDetail.tsx` | Ring + bars + report + interview Qs |

State management lives in `page.tsx` and is passed down as props — no external state library needed at this scope.
