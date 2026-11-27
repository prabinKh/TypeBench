# TypeBench

**TypeBench** is a full-stack developer and exam-preparation typing studio that combines zero-lag, character-by-character typing telemetry with a **1,290-problem sequential DSA curriculum**, **progressive blind exam recall**, **Anki-style spaced repetition (SRS)**, **in-browser code execution**, **live multiplayer races**, and a **Django + SQLite** persistent backend.

---

## About the Project

Traditional typing trainers optimize for random English prose. **TypeBench** is built specifically for students, computer science exams, and software engineering interviews:

- **Three Dedicated Practice Modes**:
  - **Programming Mode**: Syntax-highlighted code typing for TypeScript, JavaScript, Python, Rust, Go, C++, Java, SQL, and HTML/CSS with auto-indent, smart-quote normalization, and gated **in-browser execution** (Web Worker for JS/TS, Pyodide WebAssembly for Python) that checks stdout against expected output.
  - **Exam Q&A Mode**: Practice structured Question & Answer cards, bulk `Q:`/`A:` notes, JSON flashcard sets, or AI-extracted PDF/note pairs where prompts stay visible above the answer area.
  - **Normal Text Mode**: Practice essays, documentation, and definitions with full speed and rhythm analytics.
- **Sequential DSA Curriculum (`DSA Packs`)**: 1,290 curated problems across 8 core algorithm tracks (*Arrays & Two Pointers*, *Sorting & Binary Search*, *Recursion & Backtracking*, *Stacks, Queues & Linked Lists*, *Trees & BST*, *Graphs & Shortest Paths*, *Dynamic Programming & Greedy*, *Bit Manipulation & Math*), plus custom algorithm tracks and custom problems. Each problem requires a **0-error** completion to unlock the next step in sequence.
- **Database-Backed Cross-Session Persistence (Django + SQLite)**:
  - Every uploaded text, Q&A deck, custom DSA category/problem, typing attempt (`TypingSessionRecord`), SRS review schedule, daily streak heatmap, and even your **exact active page, DSA step number, and mid-typing cursor draft** is saved per user in Django's SQLite database (`backend/db.sqlite3`) and automatically restored on return.
  - Supports persistent `HttpOnly` cookie + Bearer token sessions, guest-to-account workspace merging on sign-in/register, and a full **Django Admin** panel at `/admin/`.
- **Real-Time Live Multiplayer Races**: WebSocket-powered (`/ws/race`) public auto-match rooms with a 10-second countdown as well as invite-only private rooms.

---

## How to Use TypeBench to Boost Your Examination Preparation

Follow this 5-step study loop to turn passive notes and algorithms into fast, accurate exam recall:

1. **Import Your Syllabus & Lecture Material (`Add Input`)**
   - Paste raw lecture notes, upload `.pdf` / `.txt` / `.md` study files for AI extraction (`/api/ai/extract-study`), paste `Q1:`/`A1:` exam pairs, import `.json` flashcard decks, or pull code straight from a GitHub file URL (`/api/github/import`).
2. **Climb the 3-Stage Active Recall Ladder (`Full` → `Fade 40%` → `Blind`)**
   - **Pass 1 (`Full`)**: Type the answer or solution with full visibility to learn exact syntax, definitions, and phrasing.
   - **Pass 2 (`Fade 40%`)**: Click the **Recall** toggle (or select *Try Fade 40% Recall* on the Results Dashboard) to blur 40% of key words/identifiers so your brain retrieves concepts instead of copying blindly.
   - **Pass 3 (`Blind`)**: Switch to **Blind Recall** to reproduce definitions, formulas, or algorithms from memory—hold Peek only when stuck.
3. **Review What You Forget via the `SRS Queue`**
   - Every completed test updates an Anki-style Spaced Repetition schedule: runs below **90% accuracy** or with unfixed errors reset to a **1-day** review interval, while **97%+ accuracy** advances intervals across **3 → 7 → 14 → 30 days**. Check the **SRS Queue** badge daily to clear due topics before exams.
4. **Master Algorithms Sequentially (`DSA Packs`)**
   - Work step-by-step through an algorithm track. Because the next problem only unlocks after a **0-error** solution—and JS/TS/Python snippets verify live execution output—you build muscle memory for loop invariants, edge cases, and time/space complexity.
5. **Fix Weak Keys & Track Daily Consistency (`Results` & `Streaks`)**
   - After every run, inspect the **Weak Keys & Latency** breakdown on the Results Dashboard and launch a targeted **Weak-Key Drill**, then keep your daily session goal green on the **16-Week Practice Consistency** heatmap. Sign in via **Account** so all history, DSA step numbers, and mid-test progress follow you across sessions.

---

## Screenshots of Every Page

### 1. Home Page
Overview of TypeBench metrics (DSA curriculum solved, peak WPM, due SRS reviews, total sessions), quick-start actions, and recent workspace snippets.
![Home Page](docs/screenshots/01-home.png)

### 2. Typing Arena — Programming Mode
Zero-lag smooth caret, syntax highlighting, live WPM/accuracy strip, problem statement panel, and gated **Program Execution** console.
![Typing Arena Code Mode](docs/screenshots/02-typing-arena-code.png)

### 3. Typing Arena — Exam Q&A Mode
Structured Question & Answer typing with active question prompts, progressive recall modes (`Full` / `Fade` / `Blind`), and 1-click **Share Deck** links.
![Typing Arena Exam Q&A Mode](docs/screenshots/03-typing-arena-qa.png)

### 4. Results Dashboard & Analytics
Post-session performance summary with Net/Raw WPM, accuracy, consistency, speed-over-time chart, weak-key breakdown, SRS next review badge, and recall step-up prompt.
![Results Dashboard](docs/screenshots/04-results-dashboard.png)

### 5. Add Custom Input (Code, Exam Q&A, Text, PDF/Notes & GitHub Import)
Unified composer supporting Programming, Exam Q&A (bulk text, cards, JSON upload), Normal Text, AI PDF/study note extraction, and GitHub file import.
![Add Input Composer](docs/screenshots/05-add-input.png)

### 6. Spaced Repetition (`SRS Queue`)
Automated review queue grouped into **Due Now**, **Learning**, and **Scheduled** items with instant **Fade Review** and **Review Now** actions.
![SRS Queue](docs/screenshots/06-srs-queue.png)

### 7. Sequential DSA Curriculum (`DSA Packs`)
1,290 problems organized across 8 algorithm tracks with sequential step locking, difficulty/language filters, and custom algorithm/problem creation.
![DSA Packs](docs/screenshots/07-dsa-packs.png)

### 8. Live Multiplayer Race (`Live Race`)
Real-time WebSocket auto-match room with countdown, live WPM/progress leaderboard, private room creation, and invite links.
![Live Multiplayer Race](docs/screenshots/08-live-race.png)

### 9. Streaks & Habit Profile (`Streaks`)
Editable display name and daily session goal, current/longest streaks, 16-week activity heatmap, and 30-session speed trend.
![Streaks and Profile](docs/screenshots/09-streaks-profile.png)

### 10. Account Authentication Modal (`Account`)
Sign in or register an account to sync DSA progress, typing history, settings, and resumable state to the Django SQLite database.
![Account Modal](docs/screenshots/10-account-modal.png)

### 11. Free vs Pro Plans Modal (`Free / Pro`)
Transparent breakdown of Free vs Pro study features.
![Plans Modal](docs/screenshots/11-plans-modal.png)

### 12. Django Admin Panel (`/admin/`)
Database administration interface for `AccountUser`, `AuthToken`, `WorkspaceProfile`, `SnippetItem`, `TypingSessionRecord`, `CustomDsaProblem`, and `SharedDeck`.
![Django Admin Panel](docs/screenshots/12-django-admin.png)

---

## Tech Stack & Architecture

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`src/`)
- **Backend API & Database**: Django 5.2, Django REST Framework, `django-cors-headers`, SQLite3 (`backend/`)
- **Realtime Server & Proxy**: Node.js, Express, `ws` WebSockets (`server.ts`) — serves the frontend & `/ws/race` on port `3000` and proxies `/api/*` to Django on port `8000`

---

## Local Setup & Running

### Prerequisites
- **Node.js** (`>= 20.19` / `>= 22`)
- **Python 3.12+** (`Django`, `djangorestframework`, `django-cors-headers`)

### 1. Start the Django Backend & Database (Port `8000`)
```bash
python backend/manage.py migrate
python backend/manage.py runserver 0.0.0.0:8000
```
- Django Admin: `http://localhost:8000/admin/`
- Create a superuser anytime with:
  ```bash
  python backend/manage.py createsuperuser
  ```

### 2. Install Frontend Dependencies & Start the App Server (Port `3000`)
```bash
npm install
npm run build
NODE_ENV=production npm start
```
*(Or `npm run dev` in environments where Vite dev middleware runs directly.)*

### 3. Optional Environment Variables
Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY` to enable server-side AI PDF and study note extraction (`POST /api/ai/extract-study`).

### 4. Run Backend Tests
```bash
python backend/manage.py test api .
```
