# AI Recruitment Assistant

An AI-powered recruitment platform that automates the full hiring pipeline — from parsing job descriptions and resumes, to ranking candidates, generating interview questions, and sending outreach emails or LinkedIn messages.

Built with Next.js (frontend + API) and a Python multi-agent backend (LangGraph). Uses ChromaDB for semantic search and supports OCR for scanned resumes.

## Getting Started

### 1. Clone the repo

```bash
git clone https://github.com/kenji-senpai/ai_marathon_2026.git
cd ai_marathon_2026
```

### 2. Install dependencies

**Frontend:**
```bash
npm install
```

**Backend (Python):** create a virtual environment first, then install:
```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
```

OCR for scanned PDFs and image resumes requires [Tesseract](https://github.com/tesseract-ocr/tesseract) to be installed and available on your PATH.

### 3. Start ChromaDB (optional)

ChromaDB improves semantic resume matching. If not running, the backend falls back to TF-IDF scoring automatically.

With the venv activated:
```bash
chroma run --host localhost --port 8000
```

### 4. Set up environment variables

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in the required values:

| Variable | Description |
|---|---|
| `CHUTES_API_KEY` | API key for the Chutes AI LLM provider ([chutes.ai](https://chutes.ai)) |
| `CHROMA_URL` | ChromaDB server URL (default: `http://localhost:8000`) |
| `OUTREACH_FROM` | Sender name and email for outreach emails |
| `OUTREACH_RECRUITER_NAME` | Recruiter name shown in email templates |
| `OUTREACH_EMAIL_MODE` | `smtp` for real delivery, `file` to write to `data/outbox` (demo) |
| `OUTREACH_PHONE_CALL_URL` | Calendly or scheduling link included in outreach |
| `OUTREACH_EMAIL_RECIPIENT_OVERRIDE` | (Optional) Route all emails to one inbox during demos |
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | SMTP port (usually `587`) |
| `SMTP_SECURE` | `true` for TLS, `false` for STARTTLS |
| `SMTP_USER` | SMTP login username |
| `SMTP_PASS` | SMTP login password |
| `LINKEDIN_OUTREACH_MODE` | `simulate` (logs only) or `live` |

### 5. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Branching Strategy

| Branch | Purpose |
|---|---|
| `main` | Production-ready, merge via PR only |
| `feat/<name>` | Feature branches, PR into main when done |
| `chore/<name>` | Cleanup or config changes |
