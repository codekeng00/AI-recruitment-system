# AI Recruitment Assistant

An AI-powered recruitment tool that helps HR teams find the best-matched candidates for a job description. Upload resumes, input a JD, and get ranked results with scoring, analysis reports, and recommended interview questions.

## Features

- Two-column layout: chat panel + step-by-step results panel
- Collapsible analysis config (JD input + resume upload)
- Progressive results: Parse JD → Parse Resumes → Rankings → Details & Report
- Resume parsing for TXT, PDF, DOCX, scanned PDFs, and image resumes with OCR support
- Candidate ranking with podium visualization and score ring
- Demo mode for presenting mock data without running real analysis
- Dark mode support

## Getting Started

### 1. Clone the repo

```bash
git clone https://github.com/kenji-senpai/ai_marathon_2026.git
cd ai_marathon_2026
```

### 2. Install dependencies

```bash
npm install
py -m pip install -r backend/requirements.txt
```

OCR for scanned PDFs and image resumes also requires the Tesseract OCR engine to be installed and available on your PATH.

### 3. Set up environment variables

Create a `.env.local` file in the project root:

```bash
cp .env.example .env.local
```

Then open `.env.local` and fill in your API key:

```env
CHUTES_API_KEY=your_api_key_here
```

> Get your API key from [Chutes AI](https://chutes.ai). Each team member needs their own key, or share one key within the team.

### 4. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

```
app/
  page.tsx              # Main page — state management and layout
  globals.css           # Global styles and Tailwind config
  api/chat/route.js     # AI chat API route

components/
  Header.tsx            # Top bar (Demo toggle, dark mode)
  ConfigPanel.tsx       # Collapsible JD input + resume upload
  ChatColumn.tsx        # Left column — chat interface
  ResultsColumn.tsx     # Right column — step progress + results
  steps/
    EmptyState.tsx      # Empty state before analysis
    StepJD.tsx          # Step 1: JD parsing view
    StepResumes.tsx     # Step 2: Resume parsing view
    StepRanking.tsx     # Step 3: Candidate ranking
    StepDetail.tsx      # Step 4: Candidate detail + interview questions

data/
  candidates.ts         # Mock candidate data (replace with real API later)

lib/
  types.ts              # Shared TypeScript types
  constants.ts          # Shared constants

hooks/
  useDarkMode.ts        # Dark mode state with localStorage persistence
```

## Environment Variables

| Variable | Description |
|---|---|
| `CHUTES_API_KEY` | API key for the Chutes AI LLM provider |

## Branching Strategy

| Branch | Purpose |
|---|---|
| `main` | Production-ready, merge via PR only |
| `feat/<name>` | Feature branches, PR into main when done |
| `chore/<name>` | Cleanup or config changes |
