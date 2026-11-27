import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DECKS_DIR = path.resolve(process.cwd(), '.data', 'decks');
const USERS_FILE = path.resolve(process.cwd(), '.data', 'users.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DECK_ID_REGEX = /^[a-zA-Z0-9_-]{4,24}$/;
const MAX_DECK_BYTES = 128 * 1024;
const MAX_GITHUB_BYTES = 64 * 1024;
const MAX_AI_BASE64_BYTES = 8 * 1024 * 1024;

const ALLOWLISTED_DSA_REPOS: Record<string, { owner: string; repo: string; branch: string; subPath?: string }> = {
  priyanshu: {
    owner: 'Priyanshu-Ganatra',
    repo: 'Leetcode-Codestudio-And-DSA-problems',
    branch: 'main',
  },
  shubhanshu: {
    owner: 'shubhanshurav',
    repo: 'Interview-Preparation-Notes',
    branch: 'main',
  },
  withaarzoo: {
    owner: 'withaarzoo',
    repo: 'LeetCode-Solutions',
    branch: 'main',
    subPath: 'Algorithms/src',
  },
  kartik: {
    owner: 'KartikKarakoti',
    repo: 'LeetCode_Daily_Question_2026',
    branch: 'main',
  },
  yash: {
    owner: 'Yashmenaria1',
    repo: 'Leetcode_daily_solutions',
    branch: 'main',
  },
};

const ALLOWED_AI_MIMES = new Set(['application/pdf', 'text/plain', 'text/markdown']);

const EXT_TO_LANGUAGE: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  rs: 'Rust',
  go: 'Go',
  cpp: 'C++',
  cc: 'C++',
  cxx: 'C++',
  hpp: 'C++',
  h: 'C++',
  java: 'Java',
  sql: 'SQL',
  html: 'HTML/CSS',
  css: 'HTML/CSS',
};

function sanitizeString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// ============================================================================
// Express App & API Routes
// ============================================================================
const app = express();
app.disable('x-powered-by');

// Proxy /api/* requests to Django SQLite backend when enabled (default: http://127.0.0.1:8000)
const DJANGO_BACKEND_URL = process.env.DJANGO_BACKEND_URL || 'http://127.0.0.1:8000';
if (DJANGO_BACKEND_URL !== 'off') {
  const target = new URL(DJANGO_BACKEND_URL);
  app.use('/api', (req, res, next) => {
    const headers: Record<string, string | string[] | undefined> = { ...req.headers };
    delete headers.host;
    delete headers.connection;
    const proxyReq = http.request(
      {
        hostname: target.hostname,
        port: Number(target.port) || 8000,
        path: req.originalUrl,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.status(proxyRes.statusCode || 502);
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') {
            res.setHeader(k, v);
          }
        }
        proxyRes.pipe(res);
      }
    );
    proxyReq.on('error', (err) => {
      console.error('Django API proxy error:', err.message);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Django backend unavailable.' });
      } else {
        next(err);
      }
    });
    req.pipe(proxyReq);
  });
}

app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// 1. Server-Side AI Study Note & PDF Extractor (Gemini 4 Hydrogen)
app.post('/api/ai/extract-study', async (req, res) => {
  try {
    const ai = getGenAIClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI study extraction requires a configured GEMINI_API_KEY on the server.',
      });
      return;
    }

    const body = req.body as {
      text?: unknown;
      fileBase64?: unknown;
      mimeType?: unknown;
      targetMode?: unknown;
      language?: unknown;
    };

    const targetMode = body.targetMode === 'code' ? 'code' : 'qa';
    const preferredLanguage = sanitizeString(body.language, 32) || 'Python';
    const rawText = sanitizeString(body.text, 60_000).trim();
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';

    if (!rawText && !fileBase64) {
      res.status(400).json({ error: 'Provide either study notes text or a PDF/text file.' });
      return;
    }

    if (fileBase64) {
      if (fileBase64.length > MAX_AI_BASE64_BYTES) {
        res.status(413).json({ error: 'Uploaded file exceeds the 8MB limit.' });
        return;
      }
      if (!ALLOWED_AI_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported file type. Upload PDF, TXT, or MD files.' });
        return;
      }
    }

    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];

    if (fileBase64 && mimeType) {
      parts.push({
        inlineData: {
          data: fileBase64,
          mimeType,
        },
      });
    }

    if (targetMode === 'qa') {
      parts.push({
        text: [
          'Extract concise, high-value exam study Question & Answer pairs from the provided study material.',
          'Rules:',
          '- Generate between 3 and 8 focused exam Q&A pairs.',
          '- Each answer should be 1-3 crisp, typing-friendly plain ASCII sentences (no markdown bullets, no emojis, no smart quotes).',
          '- Provide a short descriptive title (max 60 chars).',
          rawText ? `\nStudy Notes:\n${rawText}` : '',
        ].join('\n'),
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              qaItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    answer: { type: Type.STRING },
                  },
                  required: ['question', 'answer'],
                },
              },
            },
            required: ['title', 'qaItems'],
          },
        },
      });

      const parsed = JSON.parse(response.text ?? '{}') as {
        title?: string;
        qaItems?: { question?: string; answer?: string }[];
      };

      const qaItems = (Array.isArray(parsed.qaItems) ? parsed.qaItems : [])
        .map((q, idx) => ({
          id: `ai_qa_${Date.now()}_${idx}`,
          question: sanitizeString(q.question, 400).trim(),
          answer: sanitizeString(q.answer, 1200).trim(),
        }))
        .filter((q) => q.question.length > 0 && q.answer.length > 0);

      if (qaItems.length === 0) {
        res.status(422).json({ error: 'Could not extract Q&A pairs from this document.' });
        return;
      }

      res.json({
        title: sanitizeString(parsed.title, 80).trim() || 'Extracted Exam Q&A Set',
        mode: 'qa',
        qaItems,
        content: qaItems.map((q) => q.answer).join('\n'),
      });
      return;
    }

    // Code mode extraction
    parts.push({
      text: [
        `Extract or synthesize a clean, self-contained ${preferredLanguage} programming practice problem from the provided material.`,
        'Rules:',
        '- Provide a concise problem statement (question).',
        '- Provide clean, idiomatic typing-friendly source code (8-28 lines, 2 or 4 space indentation, plain ASCII).',
        '- If using JavaScript or Python, include a short print/console.log call at the bottom so it produces real output when run.',
        '- Provide the exact expected stdout output.',
        rawText ? `\nSource Notes:\n${rawText}` : '',
      ].join('\n'),
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            language: { type: Type.STRING },
            question: { type: Type.STRING },
            content: { type: Type.STRING },
            expectedOutput: { type: Type.STRING },
          },
          required: ['title', 'question', 'content', 'expectedOutput'],
        },
      },
    });

    const parsed = JSON.parse(response.text ?? '{}') as {
      title?: string;
      language?: string;
      question?: string;
      content?: string;
      expectedOutput?: string;
    };

    const codeContent = sanitizeString(parsed.content, 12_000).trim();
    if (!codeContent) {
      res.status(422).json({ error: 'Could not extract a code snippet from this material.' });
      return;
    }

    res.json({
      title: sanitizeString(parsed.title, 80).trim() || `${preferredLanguage} Study Snippet`,
      mode: 'code',
      language: sanitizeString(parsed.language, 32).trim() || preferredLanguage,
      question: sanitizeString(parsed.question, 600).trim(),
      content: codeContent,
      expectedOutput: sanitizeString(parsed.expectedOutput, 2000).trim(),
    });
  } catch (err) {
    console.error('AI study extract error:', err);
    res.status(500).json({
      error: 'Failed to extract study content. Please verify the file or notes and try again.',
    });
  }
});

// 2. SSRF-Safe GitHub Raw File Importer
app.post('/api/github/import', async (req, res) => {
  try {
    const rawUrl = sanitizeString((req.body as { url?: unknown })?.url, 1024).trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Please enter a GitHub file URL.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid URL format.' });
      return;
    }

    if (parsedUrl.protocol !== 'https:') {
      res.status(400).json({ error: 'Only HTTPS GitHub URLs are permitted.' });
      return;
    }

    const host = parsedUrl.hostname.toLowerCase();
    let targetUrl: URL;

    if (host === 'raw.githubusercontent.com') {
      const segments = parsedUrl.pathname.split('/').filter(Boolean);
      if (segments.length < 4 || segments.some((s) => s === '..' || s === '.')) {
        res.status(400).json({ error: 'Invalid raw GitHub file path.' });
        return;
      }
      targetUrl = new URL(`https://raw.githubusercontent.com/${segments.join('/')}`);
    } else if (host === 'github.com' || host === 'www.github.com') {
      const segments = parsedUrl.pathname.split('/').filter(Boolean);
      // Expect /:owner/:repo/blob/:branch/:path...
      if (
        segments.length < 5 ||
        segments[2] !== 'blob' ||
        segments.some((s) => s === '..' || s === '.')
      ) {
        res.status(400).json({
          error: 'Paste a direct GitHub file URL (e.g., https://github.com/owner/repo/blob/main/file.ts).',
        });
        return;
      }
      const [owner, repo, , branch, ...filePath] = segments;
      targetUrl = new URL(
        `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${filePath.map(encodeURIComponent).join('/')}`
      );
    } else {
      res.status(400).json({
        error: 'Only github.com and raw.githubusercontent.com URLs are supported.',
      });
      return;
    }

    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'text/plain',
        'User-Agent': 'TypeBench-GitHub-Importer',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      res.status(400).json({ error: 'Redirects are blocked for security. Use the direct file URL.' });
      return;
    }

    if (!response.ok) {
      res.status(response.status === 404 ? 404 : 502).json({
        error:
          response.status === 404
            ? 'GitHub file not found or repository is private.'
            : 'Unable to fetch file from GitHub.',
      });
      return;
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_GITHUB_BYTES) {
      res.status(413).json({ error: 'File is larger than 64KB. Choose a smaller source file.' });
      return;
    }

    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_GITHUB_BYTES) {
      res.status(413).json({ error: 'File is larger than 64KB. Choose a smaller source file.' });
      return;
    }

    const fileName = decodeURIComponent(targetUrl.pathname.split('/').pop() || 'github-snippet');
    const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() ?? '' : '';
    const language = EXT_TO_LANGUAGE[ext] || 'Custom';

    // Cap to first 80 lines so typing test remains practical
    const trimmedLines = text.replace(/\r\n/g, '\n').split('\n').slice(0, 80).join('\n').trim();

    res.json({
      title: fileName.slice(0, 80),
      content: trimmedLines,
      language,
    });
  } catch (err) {
    console.error('GitHub import error:', err);
    res.status(500).json({ error: 'Failed to fetch source file from GitHub.' });
  }
});

// 3. Shareable Study Decks (1-Click Link Persistence)
app.post('/api/decks', async (req, res) => {
  try {
    const body = req.body as {
      title?: unknown;
      content?: unknown;
      mode?: unknown;
      language?: unknown;
      question?: unknown;
      expectedOutput?: unknown;
      qaItems?: unknown;
    };

    const mode = body.mode === 'code' || body.mode === 'qa' || body.mode === 'text' ? body.mode : null;
    const content = sanitizeString(body.content, 40_000);
    const title = sanitizeString(body.title, 120).trim() || 'Shared Study Deck';

    if (!mode || content.trim().length < 2) {
      res.status(400).json({ error: 'Invalid deck content.' });
      return;
    }

    const qaItems = Array.isArray(body.qaItems)
      ? body.qaItems
          .slice(0, 50)
          .map((q: unknown, idx: number) => {
            const obj = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
            return {
              id: `shared_qa_${idx}`,
              question: sanitizeString(obj.question, 600).trim(),
              answer: sanitizeString(obj.answer, 2000).trim(),
            };
          })
          .filter((q) => q.question.length > 0 && q.answer.length > 0)
      : undefined;

    const deckId = crypto.randomBytes(6).toString('base64url');
    const payload = {
      id: deckId,
      title,
      content,
      mode,
      language: mode === 'code' ? sanitizeString(body.language, 32) || 'Custom' : undefined,
      question: mode === 'code' ? sanitizeString(body.question, 1000).trim() || undefined : undefined,
      expectedOutput:
        mode === 'code' ? sanitizeString(body.expectedOutput, 4000).trim() || undefined : undefined,
      qaItems: mode === 'qa' ? qaItems : undefined,
      createdAt: Date.now(),
    };

    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_DECK_BYTES) {
      res.status(413).json({ error: 'Deck exceeds 128KB share limit.' });
      return;
    }

    await fs.mkdir(DECKS_DIR, { recursive: true });
    const targetPath = path.resolve(DECKS_DIR, `${deckId}.json`);
    if (!targetPath.startsWith(DECKS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid deck identifier.' });
      return;
    }

    await fs.writeFile(targetPath, serialized, 'utf8');
    res.status(201).json({ id: deckId, deck: payload });
  } catch (err) {
    console.error('Deck save error:', err);
    res.status(500).json({ error: 'Could not save shareable deck.' });
  }
});

app.get('/api/decks/:id', async (req, res) => {
  try {
    const deckId = req.params.id;
    if (!DECK_ID_REGEX.test(deckId)) {
      res.status(400).json({ error: 'Invalid deck ID.' });
      return;
    }

    const targetPath = path.resolve(DECKS_DIR, `${deckId}.json`);
    if (!targetPath.startsWith(DECKS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid deck path.' });
      return;
    }

    const raw = await fs.readFile(targetPath, 'utf8');
    res.json({ deck: JSON.parse(raw) });
  } catch {
    res.status(404).json({ error: 'Shared deck not found.' });
  }
});

// ============================================================================
// 4. Account Authentication (scrypt + HMAC-SHA256 Bearer Tokens, No LocalStorage)
// ============================================================================
interface StoredUser {
  id: string;
  email: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
  completedDsaIds: string[];
}

const revokedTokens = new Set<string>();

async function loadUsers(): Promise<StoredUser[]> {
  try {
    const raw = await fs.readFile(USERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredUser[]) : [];
  } catch {
    return [];
  }
}

async function saveUsers(users: StoredUser[]): Promise<void> {
  const dataDir = path.dirname(USERS_FILE);
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function signAuthToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      iat: Date.now(),
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
      jti: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token: string): { sub: string } | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!data.sub || !data.exp || data.exp < Date.now()) return null;
    return { sub: data.sub };
  } catch {
    return null;
  }
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice('Bearer '.length).trim() || null;
}

function toPublicUser(u: StoredUser) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    createdAt: u.createdAt,
    completedDsaIds: u.completedDsaIds,
  };
}

app.post('/api/auth/register', async (req, res) => {
  try {
    const body = req.body as {
      email?: unknown;
      password?: unknown;
      displayName?: unknown;
      completedDsaIds?: unknown;
    };
    const email = sanitizeString(body.email, 120).trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName = sanitizeString(body.displayName, 36).trim() || email.split('@')[0] || 'Typist';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    const users = await loadUsers();
    if (users.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const initialDsa = Array.isArray(body.completedDsaIds)
      ? body.completedDsaIds
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.slice(0, 64))
          .slice(0, 500)
      : [];

    const newUser: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email,
      displayName,
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: Date.now(),
      completedDsaIds: Array.from(new Set(initialDsa)),
    };

    users.push(newUser);
    await saveUsers(users);

    const token = signAuthToken(newUser.id);
    res.status(201).json({ token, user: toPublicUser(newUser) });
  } catch (err) {
    console.error('Auth register error:', err);
    res.status(500).json({ error: 'Could not create account.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const body = req.body as { email?: unknown; password?: unknown };
    const email = sanitizeString(body.email, 120).trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const users = await loadUsers();
    const user = users.find((u) => u.email === email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const candidateHash = hashPassword(password, user.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(user.passwordHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signAuthToken(user.id);
    res.json({ token, user: toPublicUser(user) });
  } catch (err) {
    console.error('Auth login error:', err);
    res.status(500).json({ error: 'Sign in failed.' });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const token = extractBearerToken(req);
  const verified = token ? verifyAuthToken(token) : null;
  if (!verified) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  const users = await loadUsers();
  const user = users.find((u) => u.id === verified.sub);
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user: toPublicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    revokedTokens.add(token);
  }
  res.json({ ok: true });
});

app.post('/api/auth/dsa-progress', async (req, res) => {
  try {
    const token = extractBearerToken(req);
    const verified = token ? verifyAuthToken(token) : null;
    if (!verified) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const body = req.body as { completedDsaIds?: unknown };
    if (!Array.isArray(body.completedDsaIds)) {
      res.status(400).json({ error: 'completedDsaIds must be an array.' });
      return;
    }

    const cleanIds = body.completedDsaIds
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.slice(0, 64))
      .slice(0, 500);

    const users = await loadUsers();
    const idx = users.findIndex((u) => u.id === verified.sub);
    if (idx < 0) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    users[idx].completedDsaIds = Array.from(new Set([...users[idx].completedDsaIds, ...cleanIds]));
    await saveUsers(users);
    res.json({ user: toPublicUser(users[idx]) });
  } catch (err) {
    console.error('DSA progress sync error:', err);
    res.status(500).json({ error: 'Could not save progress.' });
  }
});

// ============================================================================
// 5. Allowlisted 5-Repo GitHub DSA Problem Explorer (SSRF-Safe)
// ============================================================================
function inferDsaAlgorithmCategory(name: string): string {
  const lower = name.toLowerCase();
  if (/tree|bst|node|leaf|depth|root|forest|ancestor/.test(lower)) return 'Trees & BST';
  if (/graph|path|matrix|island|bfs|dfs|grid|topo|shortest|dijkstra/.test(lower))
    return 'Graphs & Shortest Paths';
  if (/dp|dynamic|subsequence|partition|knapsack|chain|grid|paint|greedy|jump|stock/.test(lower))
    return 'Dynamic Programming & Greedy';
  if (/bit|binary|complement|xor|divisor|number|prime|math|base 10/.test(lower))
    return 'Bit Manipulation & Math';
  if (/stack|queue|linked|list|parenthes|brace|bracket/.test(lower))
    return 'Stacks, Queues & Linked Lists';
  if (/recurs|backtrack|palindrome|fibonacci|permut|subset|happy string/.test(lower))
    return 'Recursion & Backtracking';
  if (/sort|merge|quick|binary search|mountain|insertion/.test(lower))
    return 'Sorting & Binary Search';
  return 'Arrays & Two Pointers';
}

app.get('/api/dsa/repos/:repoKey/files', async (req, res) => {
  try {
    const repoCfg = ALLOWLISTED_DSA_REPOS[req.params.repoKey];
    if (!repoCfg) {
      res.status(400).json({ error: 'Unknown DSA repository key.' });
      return;
    }

    const basePath = repoCfg.subPath ? `/${repoCfg.subPath}` : '';
    const apiUrl = `https://api.github.com/repos/${repoCfg.owner}/${repoCfg.repo}/contents${basePath}`;
    const ghRes = await fetch(apiUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'TypeBench-DSA-Explorer',
      },
    });

    if (!ghRes.ok) {
      res.status(502).json({ error: 'GitHub API rate limit or network error.' });
      return;
    }

    const entries = (await ghRes.json()) as {
      name: string;
      path: string;
      type: string;
    }[];

    if (!Array.isArray(entries)) {
      res.json({ files: [] });
      return;
    }

    const items = entries
      .filter(
        (e) =>
          !e.name.startsWith('.') &&
          e.name.toLowerCase() !== 'readme.md' &&
          (e.type === 'file' || (req.params.repoKey === 'withaarzoo' && e.type === 'dir'))
      )
      .slice(0, 60)
      .map((e) => ({
        name: e.name,
        path: e.path,
        type: e.type,
        category: inferDsaAlgorithmCategory(e.name),
      }));

    res.json({ repo: `${repoCfg.owner}/${repoCfg.repo}`, files: items });
  } catch (err) {
    console.error('DSA repo listing error:', err);
    res.status(500).json({ error: 'Failed to browse GitHub DSA repository.' });
  }
});

app.post('/api/dsa/repos/:repoKey/load', async (req, res) => {
  try {
    const repoCfg = ALLOWLISTED_DSA_REPOS[req.params.repoKey];
    if (!repoCfg) {
      res.status(400).json({ error: 'Unknown DSA repository key.' });
      return;
    }

    const filePath = sanitizeString((req.body as { filePath?: unknown })?.filePath, 300).trim();
    const isDirEntry = Boolean((req.body as { isDir?: unknown })?.isDir);
    if (!filePath || filePath.includes('..') || filePath.startsWith('/')) {
      res.status(400).json({ error: 'Invalid repository file path.' });
      return;
    }

    const safeSegments = filePath.split('/').filter(Boolean);
    if (safeSegments.some((s) => s === '.' || s === '..')) {
      res.status(400).json({ error: 'Invalid path segment.' });
      return;
    }

    let targetRawPath = safeSegments.map(encodeURIComponent).join('/');
    let resolvedFileName = safeSegments[safeSegments.length - 1] || 'Solution';

    // Handle withaarzoo problem directories (Algorithms/src/<problem>/Code/<file>)
    if (isDirEntry && req.params.repoKey === 'withaarzoo') {
      const codeDirUrl = `https://api.github.com/repos/${repoCfg.owner}/${repoCfg.repo}/contents/${targetRawPath}/Code`;
      const dirRes = await fetch(codeDirUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'TypeBench-DSA-Explorer' },
      });
      if (!dirRes.ok) {
        res.status(404).json({ error: 'No Code folder found for this problem.' });
        return;
      }
      const codeFiles = (await dirRes.json()) as { name: string; path: string; type: string }[];
      const pick = Array.isArray(codeFiles)
        ? codeFiles.find((f) => /\.(cpp|py|js|ts|java)$/i.test(f.name)) ?? codeFiles[0]
        : null;
      if (!pick) {
        res.status(404).json({ error: 'No source code file found in problem folder.' });
        return;
      }
      targetRawPath = pick.path
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/');
      resolvedFileName = pick.name;
    }

    const rawUrl = `https://raw.githubusercontent.com/${repoCfg.owner}/${repoCfg.repo}/${repoCfg.branch}/${targetRawPath}`;
    const rawRes = await fetch(rawUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'text/plain', 'User-Agent': 'TypeBench-DSA-Explorer' },
    });

    if (!rawRes.ok) {
      res.status(404).json({ error: 'Could not load source code from GitHub repository.' });
      return;
    }

    const codeText = await rawRes.text();
    if (Buffer.byteLength(codeText, 'utf8') > MAX_GITHUB_BYTES) {
      res.status(413).json({ error: 'File exceeds 64KB limit.' });
      return;
    }

    const ext = resolvedFileName.includes('.')
      ? resolvedFileName.split('.').pop()?.toLowerCase() ?? ''
      : '';
    let language = EXT_TO_LANGUAGE[ext] || 'C++';
    if (!ext) {
      language = /\bdef\s+\w+\(/.test(codeText)
        ? 'Python'
        : /\bfunction\s+\w+|const\s+\w+\s*=/.test(codeText)
          ? 'JavaScript'
          : 'C++';
    }

    const cleanCode = codeText.replace(/\r\n/g, '\n').split('\n').slice(0, 60).join('\n').trim();
    const displayTitle = safeSegments[safeSegments.length - 1]
      .replace(/\.(cpp|py|js|ts|java)$/i, '')
      .replace(/^CS_\d+_/, '')
      .replace(/_/g, ' ');

    res.json({
      title: displayTitle.slice(0, 80),
      code: cleanCode,
      language,
      category: inferDsaAlgorithmCategory(displayTitle),
      sourceRepoName: `${repoCfg.owner}/${repoCfg.repo}`,
      sourceFile: filePath,
      question: `Implement and trace the solution for "${displayTitle}" from ${repoCfg.owner}/${repoCfg.repo}.`,
      expectedOutput: `Verified solution for ${displayTitle} (${language}).`,
      answerExplanation: `Imported directly from ${repoCfg.owner}/${repoCfg.repo} (${filePath}). Complete typing with 0 errors to unlock the next sequential problem.`,
    });
  } catch (err) {
    console.error('DSA repo load error:', err);
    res.status(500).json({ error: 'Failed to load problem code from GitHub.' });
  }
});

// ============================================================================
// Authoritative Live Multiplayer Race Rooms (WebSocket /ws/race)
// ============================================================================
interface RaceSnippet {
  title: string;
  content: string;
  mode: 'code' | 'text' | 'qa';
  language?: string;
  question?: string;
  qaItems?: { id: string; question: string; answer: string }[];
}

interface ServerParticipant {
  id: string;
  name: string;
  ws: WebSocket;
  progress: number;
  wpm: number;
  accuracy: number;
  finished: boolean;
  finishTimeMs: number | null;
  isHost: boolean;
}

interface ServerRoom {
  roomCode: string;
  isPublic: boolean;
  status: 'waiting' | 'countdown' | 'running' | 'finished';
  countdownSec: number;
  startedAt: number | null;
  snippet: RaceSnippet;
  participants: Map<string, ServerParticipant>;
  countdownTimer: NodeJS.Timeout | null;
}

const DEFAULT_PUBLIC_RACE_SNIPPETS: RaceSnippet[] = [
  {
    title: 'Two Sum — Fast Hash Map',
    mode: 'code',
    language: 'JavaScript',
    content: `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
  return [];
}`,
  },
  {
    title: 'Binary Search — Iterative',
    mode: 'code',
    language: 'C++',
    content: `int binarySearch(vector<int>& arr, int target) {
  int left = 0, right = arr.size() - 1;
  while (left <= right) {
    int mid = left + (right - left) / 2;
    if (arr[mid] == target) return mid;
    if (arr[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}`,
  },
  {
    title: 'Valid Parentheses — Stack',
    mode: 'code',
    language: 'Python',
    content: `def is_valid(s: str) -> bool:
    stack = []
    pairs = {')': '(', ']': '[', '}': '{'}
    for ch in s:
        if ch in pairs:
            if not stack or stack.pop() != pairs[ch]:
                return False
        else:
            stack.append(ch)
    return not stack`,
  },
];

let publicSnippetCursor = 0;
const raceRooms = new Map<string, ServerRoom>();

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

function serializeRoom(room: ServerRoom) {
  return {
    roomCode: room.roomCode,
    isPublic: room.isPublic,
    status: room.status,
    countdownSec: room.countdownSec,
    startedAt: room.startedAt,
    snippet: room.snippet,
    participants: Array.from(room.participants.values()).map((p) => ({
      id: p.id,
      name: p.name,
      progress: p.progress,
      wpm: p.wpm,
      accuracy: p.accuracy,
      finished: p.finished,
      finishTimeMs: p.finishTimeMs,
      isHost: p.isHost,
    })),
  };
}

function broadcastRoom(room: ServerRoom) {
  const msg = JSON.stringify({ type: 'room:state', room: serializeRoom(room) });
  for (const p of room.participants.values()) {
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  }
}

function startRoomCountdown(room: ServerRoom, seconds: number) {
  if (room.countdownTimer) {
    clearInterval(room.countdownTimer);
    room.countdownTimer = null;
  }

  for (const p of room.participants.values()) {
    p.progress = 0;
    p.wpm = 0;
    p.accuracy = 100;
    p.finished = false;
    p.finishTimeMs = null;
  }

  room.status = 'countdown';
  room.countdownSec = Math.max(1, seconds);
  room.startedAt = null;
  broadcastRoom(room);

  room.countdownTimer = setInterval(() => {
    if (!raceRooms.has(room.roomCode)) {
      if (room.countdownTimer) clearInterval(room.countdownTimer);
      room.countdownTimer = null;
      return;
    }
    room.countdownSec -= 1;
    if (room.countdownSec <= 0) {
      if (room.countdownTimer) {
        clearInterval(room.countdownTimer);
        room.countdownTimer = null;
      }
      room.status = 'running';
      room.countdownSec = 0;
      room.startedAt = Date.now();
      broadcastRoom(room);
    } else {
      broadcastRoom(room);
    }
  }, 1000);
}

function removeParticipant(room: ServerRoom, clientId: string) {
  const leaving = room.participants.get(clientId);
  if (!leaving) return;
  room.participants.delete(clientId);

  if (room.participants.size === 0) {
    if (room.countdownTimer) clearInterval(room.countdownTimer);
    raceRooms.delete(room.roomCode);
    return;
  }

  if (leaving.isHost) {
    const nextHost = room.participants.values().next().value;
    if (nextHost) nextHost.isHost = true;
  }

  broadcastRoom(room);
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

wss.on('connection', (ws: WebSocket) => {
  const clientId = crypto.randomBytes(6).toString('hex');
  let activeRoom: ServerRoom | null = null;

  ws.send(JSON.stringify({ type: 'welcome', clientId }));

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;

    // Automatic matchmaking: join an open public countdown room or create one with a 10s auto-start countdown
    if (type === 'quick_join') {
      if (activeRoom) {
        removeParticipant(activeRoom, clientId);
        activeRoom = null;
      }

      let openRoom: ServerRoom | null = null;
      for (const candidate of raceRooms.values()) {
        if (
          candidate.isPublic &&
          (candidate.status === 'waiting' || candidate.status === 'countdown') &&
          candidate.participants.size < 12
        ) {
          openRoom = candidate;
          break;
        }
      }

      if (openRoom) {
        const playerName =
          sanitizeString(msg.playerName, 24).trim() || `Racer ${openRoom.participants.size + 1}`;
        openRoom.participants.set(clientId, {
          id: clientId,
          name: playerName,
          ws,
          progress: 0,
          wpm: 0,
          accuracy: 100,
          finished: false,
          finishTimeMs: null,
          isHost: false,
        });
        activeRoom = openRoom;
        if (openRoom.status === 'waiting') {
          startRoomCountdown(openRoom, 10);
        } else {
          broadcastRoom(openRoom);
        }
        return;
      }

      // Create a fresh public room and immediately begin the 10-second auto-start countdown
      const pickedSnippet =
        DEFAULT_PUBLIC_RACE_SNIPPETS[publicSnippetCursor % DEFAULT_PUBLIC_RACE_SNIPPETS.length];
      publicSnippetCursor += 1;

      const roomCode = generateRoomCode();
      const playerName = sanitizeString(msg.playerName, 24).trim() || 'Racer 1';

      const room: ServerRoom = {
        roomCode,
        isPublic: true,
        status: 'countdown',
        countdownSec: 10,
        startedAt: null,
        snippet: pickedSnippet,
        participants: new Map(),
        countdownTimer: null,
      };

      room.participants.set(clientId, {
        id: clientId,
        name: playerName,
        ws,
        progress: 0,
        wpm: 0,
        accuracy: 100,
        finished: false,
        finishTimeMs: null,
        isHost: true,
      });

      raceRooms.set(roomCode, room);
      activeRoom = room;
      startRoomCountdown(room, 10);
      return;
    }

    if (type === 'create') {
      if (activeRoom) {
        removeParticipant(activeRoom, clientId);
        activeRoom = null;
      }

      const rawSnippet = (msg.snippet && typeof msg.snippet === 'object'
        ? msg.snippet
        : {}) as Record<string, unknown>;
      const content = sanitizeString(rawSnippet.content, 10_000).trim();
      if (content.length < 5) {
        ws.send(JSON.stringify({ type: 'error', message: 'Snippet is too short for a race.' }));
        return;
      }

      const mode =
        rawSnippet.mode === 'code' || rawSnippet.mode === 'qa' || rawSnippet.mode === 'text'
          ? rawSnippet.mode
          : 'code';

      const roomCode = generateRoomCode();
      const playerName = sanitizeString(msg.playerName, 24).trim() || 'Racer 1';

      const room: ServerRoom = {
        roomCode,
        isPublic: false,
        status: 'waiting',
        countdownSec: 10,
        startedAt: null,
        snippet: {
          title: sanitizeString(rawSnippet.title, 80).trim() || 'Live Race',
          content,
          mode,
          language: sanitizeString(rawSnippet.language, 32) || undefined,
          question: sanitizeString(rawSnippet.question, 600) || undefined,
          qaItems: Array.isArray(rawSnippet.qaItems)
            ? (rawSnippet.qaItems as { id: string; question: string; answer: string }[]).slice(0, 20)
            : undefined,
        },
        participants: new Map(),
        countdownTimer: null,
      };

      room.participants.set(clientId, {
        id: clientId,
        name: playerName,
        ws,
        progress: 0,
        wpm: 0,
        accuracy: 100,
        finished: false,
        finishTimeMs: null,
        isHost: true,
      });

      raceRooms.set(roomCode, room);
      activeRoom = room;
      broadcastRoom(room);
      return;
    }

    if (type === 'join') {
      if (activeRoom) {
        removeParticipant(activeRoom, clientId);
        activeRoom = null;
      }

      const code = sanitizeString(msg.roomCode, 12).trim().toUpperCase();
      const room = raceRooms.get(code);
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', message: `Room "${code}" not found.` }));
        return;
      }
      if (room.participants.size >= 12) {
        ws.send(JSON.stringify({ type: 'error', message: 'Room is full (max 12 racers).' }));
        return;
      }

      const playerName =
        sanitizeString(msg.playerName, 24).trim() || `Racer ${room.participants.size + 1}`;

      room.participants.set(clientId, {
        id: clientId,
        name: playerName,
        ws,
        progress: 0,
        wpm: 0,
        accuracy: 100,
        finished: false,
        finishTimeMs: null,
        isHost: false,
      });

      activeRoom = room;
      // When a 2nd player joins a waiting private room, automatically start the 10-second countdown
      if (!room.isPublic && room.status === 'waiting' && room.participants.size >= 2) {
        startRoomCountdown(room, 10);
      } else {
        broadcastRoom(room);
      }
      return;
    }

    if (!activeRoom) return;
    const me = activeRoom.participants.get(clientId);
    if (!me) return;

    if (type === 'start') {
      if (!me.isHost) return;
      if (activeRoom.status === 'countdown') {
        // Host clicked Start Now during 10s wait — accelerate to 3s launch
        if (activeRoom.countdownSec > 3) {
          startRoomCountdown(activeRoom, 3);
        }
        return;
      }
      startRoomCountdown(activeRoom, 3);
      return;
    }

    if (type === 'reset') {
      if (!me.isHost) return;
      if (activeRoom.countdownTimer) {
        clearInterval(activeRoom.countdownTimer);
        activeRoom.countdownTimer = null;
      }
      activeRoom.status = 'waiting';
      activeRoom.countdownSec = 10;
      activeRoom.startedAt = null;
      for (const p of activeRoom.participants.values()) {
        p.progress = 0;
        p.wpm = 0;
        p.accuracy = 100;
        p.finished = false;
        p.finishTimeMs = null;
      }
      broadcastRoom(activeRoom);
      return;
    }

    if (type === 'progress' && activeRoom.status === 'running') {
      const progress = Math.max(0, Math.min(100, Number(msg.progress) || 0));
      const wpm = Math.max(0, Math.min(400, Math.round(Number(msg.wpm) || 0)));
      const accuracy = Math.max(0, Math.min(100, Math.round(Number(msg.accuracy) || 100)));
      me.progress = progress;
      me.wpm = wpm;
      me.accuracy = accuracy;
      broadcastRoom(activeRoom);
      return;
    }

    if (type === 'finish' && activeRoom.status === 'running') {
      if (!me.finished) {
        me.progress = 100;
        me.wpm = Math.max(0, Math.min(400, Math.round(Number(msg.wpm) || me.wpm)));
        me.accuracy = Math.max(0, Math.min(100, Math.round(Number(msg.accuracy) || me.accuracy)));
        me.finished = true;
        me.finishTimeMs = activeRoom.startedAt ? Math.max(100, Date.now() - activeRoom.startedAt) : 1000;
      }

      const allDone = Array.from(activeRoom.participants.values()).every((p) => p.finished);
      if (allDone) {
        activeRoom.status = 'finished';
      }
      broadcastRoom(activeRoom);
    }
  });

  ws.on('close', () => {
    if (activeRoom) {
      removeParticipant(activeRoom, clientId);
      activeRoom = null;
    }
  });
});

// ============================================================================
// HTTP Server + Vite Middleware (Dev) / Static Dist (Prod)
// ============================================================================
async function startServer() {
  const server = http.createServer(app);

  server.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname === '/ws/race') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
        return;
      }
    } catch {
      // Ignore malformed upgrade URL
    }
    socket.destroy();
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TypeBench server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
