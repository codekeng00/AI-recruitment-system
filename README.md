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

## Deploy as a Web App

This project should be deployed as a Docker service, not as a static site or a
standard serverless Next.js app. Resume analysis starts a Python subprocess,
OCR requires Tesseract, and sessions are stored on the local filesystem.

### Recommended: Railway

1. Push this directory to a GitHub repository.
2. In Railway, create a project and choose **Deploy from GitHub repo**.
3. If this project is inside a larger repository, set the service root
   directory to `ai_marathon_2026`. Railway will detect the `Dockerfile`.
4. Add these service variables:

   ```text
   CHUTES_API_KEY=...
   CHROMA_URL=...
   OUTREACH_FROM=...
   OUTREACH_RECRUITER_NAME=Recruitment Team
   OUTREACH_EMAIL_MODE=smtp
   OUTREACH_PHONE_CALL_URL=...
   SMTP_HOST=...
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=...
   SMTP_PASS=...
   LINKEDIN_OUTREACH_MODE=simulate
   ```

   `CHROMA_URL` is optional because the application falls back to local
   retrieval when ChromaDB is unavailable. Do not set it to `localhost`
   unless ChromaDB runs in the same container.

5. Add a Railway volume mounted at `/app/data`. This preserves analysis
   sessions and outreach records across restarts and deployments.
6. In service settings, set the health check path to `/api/health`.
7. Under **Networking**, generate a public domain.

Railway supplies `PORT` automatically. The container listens on
`0.0.0.0:$PORT` through `next start`.

### Local Production Test

Build and run the same image before deploying:

```bash
docker build -t ai-recruitment-app .
docker run --rm -p 3000:3000 \
  --env-file .env.local \
  -e PORT=3000 \
  -v ai-recruitment-data:/app/data \
  ai-recruitment-app
```

Then open [http://localhost:3000](http://localhost:3000) and verify
[http://localhost:3000/api/health](http://localhost:3000/api/health).

### Production Notes

- Use SMTP mode in production. File mode writes messages to `/app/data/outbox`.
- A local filesystem volume limits the app to one replica. Move sessions and
  feedback to a database/object store before horizontally scaling.
- Use a hosted ChromaDB endpoint for semantic retrieval. A separate ChromaDB
  service must use persistent storage as well.
- Keep `.env.local` out of Git and configure all secrets in the hosting
  provider's environment-variable settings.

