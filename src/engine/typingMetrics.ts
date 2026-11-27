import {
  CharErrorBreakdown,
  CharState,
  CharStats,
  InputMode,
  KeystrokeLog,
  LiveMetrics,
  QAItem,
  QAResultSummary,
  SecondSample,
  TypingResult,
} from '../types/typing';

/**
 * Normalizes pasted user text/code so untypable characters (CRLF, smart quotes,
 * non-breaking spaces, trailing line spaces) never trap the user.
 */
export function normalizeInputText(
  raw: string,
  mode: InputMode,
  options?: {
    normalizeSmartChars?: boolean;
    tabSize?: number;
    trimTrailingSpaces?: boolean;
  }
): string {
  const normalizeSmartChars = options?.normalizeSmartChars ?? true;
  const tabSize = options?.tabSize ?? 2;
  const trimTrailingSpaces = options?.trimTrailingSpaces ?? true;

  let text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  text = text.replace(/\u00A0/g, ' ').replace(/[\u200B-\u200D\uFEFF]/g, '');

  if (normalizeSmartChars) {
    text = text
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...');
  }

  const spaces = ' '.repeat(tabSize);
  text = text.replace(/\t/g, spaces);

  if (mode === 'code') {
    const lines = text
      .split('\n')
      .map((line) => (trimTrailingSpaces ? line.replace(/[ \t]+$/, '') : line));
    while (lines.length > 0 && lines[0].trim() === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines.join('\n');
  }

  const lines = text.split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim());
  return lines
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
    .trim();
}

/**
 * Parses a JSON array (or wrapped object) of Exam Q&A items:
 *   [{ "id": 1, "question": "...", "answer": "..." }, ...]
 * Also accepts wrapper objects like { "questions": [...] } / { "items": [...] }
 * and alternative field aliases (q/a, prompt/response).
 */
export function parseQAJson(
  raw: string,
  normalizeSmartChars = true
): { items: QAItem[]; error: string | null } {
  let cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) return { items: [], error: null };

  // Strip optional markdown code fences (e.g., ```json ... ```)
  const fenceMatch = cleaned.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return {
      items: [],
      error: `Invalid JSON: ${message}`,
    };
  }

  let rawList: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateKey = ['questions', 'items', 'qaItems', 'qa', 'data', 'cards'].find((k) =>
      Array.isArray(obj[k])
    );
    if (candidateKey) {
      rawList = obj[candidateKey] as unknown[];
    } else if ('question' in obj || 'q' in obj || 'prompt' in obj) {
      rawList = [obj];
    }
  }

  if (!rawList) {
    return {
      items: [],
      error: 'Expected a JSON array like [{ "id": 1, "question": "...", "answer": "..." }].',
    };
  }

  const items: QAItem[] = [];
  rawList.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const record = entry as Record<string, unknown>;
    const rawQuestion = record.question ?? record.q ?? record.prompt;
    const rawAnswer = record.answer ?? record.a ?? record.response;
    if (typeof rawQuestion !== 'string' || typeof rawAnswer !== 'string') return;

    const question = normalizeInputText(rawQuestion, 'text', { normalizeSmartChars });
    const answer = normalizeInputText(rawAnswer, 'text', { normalizeSmartChars });
    if (!question || !answer) return;

    const rawId = record.id;
    const safeId =
      typeof rawId === 'string' || typeof rawId === 'number'
        ? `qa_json_${String(rawId)}_${idx}`
        : `qa_json_${idx + 1}`;

    items.push({ id: safeId, question, answer });
  });

  if (items.length === 0) {
    return {
      items: [],
      error: 'No valid entries found. Each object needs non-empty "question" and "answer" strings.',
    };
  }

  return { items, error: null };
}

export function serializeQAToJson(items: QAItem[]): string {
  const formatted = items.map((item, idx) => ({
    id: idx + 1,
    question: item.question,
    answer: item.answer,
  }));
  return JSON.stringify(formatted, null, 2);
}

/**
 * Parses bulk pasted exam Question & Answer text into structured QAItem pairs.
 * Supports:
 *   - JSON array format: [{ "id": 1, "question": "...", "answer": "..." }]
 *   - Q: ... / A: ... (or Q1:, Q2., Question 1:, Ans:, Answer:)
 *   - Numbered questions followed by Answer: ...
 *   - Alternating Question / Answer lines separated by blank lines
 */
export function parseBulkQA(raw: string, normalizeSmartChars = true): QAItem[] {
  const cleaned = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) return [];

  // Auto-detect JSON array or object pasted into bulk text area
  if (cleaned.startsWith('[') || cleaned.startsWith('{') || cleaned.startsWith('```')) {
    const jsonResult = parseQAJson(cleaned, normalizeSmartChars);
    if (jsonResult.items.length > 0) {
      return jsonResult.items;
    }
  }

  const qPrefixRe = /^(?:q(?:uestion)?\s*\d*\s*[:.)-]|(?:\d+\s*[.)]))\s*(.*)$/i;
  const aPrefixRe = /^(?:a(?:ns(?:wer)?)?\s*\d*\s*[:.)-])\s*(.*)$/i;

  const lines = cleaned.split('\n');
  const explicitItems: { q: string[]; a: string[] }[] = [];
  let current: { q: string[]; a: string[] } | null = null;
  let section: 'q' | 'a' | null = null;

  const hasExplicitTags = lines.some((l) => qPrefixRe.test(l.trim()) || aPrefixRe.test(l.trim()));

  if (hasExplicitTags) {
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        continue;
      }

      const aMatch = trimmed.match(aPrefixRe);
      if (aMatch) {
        if (!current) {
          current = { q: ['Question'], a: [] };
        }
        section = 'a';
        if (aMatch[1].trim()) current.a.push(aMatch[1].trim());
        continue;
      }

      const qMatch = trimmed.match(qPrefixRe);
      if (qMatch && (section !== 'q' || current === null || current.a.length > 0)) {
        if (current && (current.q.length > 0 || current.a.length > 0)) {
          explicitItems.push(current);
        }
        current = { q: [], a: [] };
        section = 'q';
        if (qMatch[1].trim()) current.q.push(qMatch[1].trim());
        continue;
      }

      if (!current) {
        current = { q: [trimmed], a: [] };
        section = 'q';
      } else if (section === 'a') {
        current.a.push(trimmed);
      } else {
        // If question already has a line ending with '?' and next line has no prefix, treat as answer
        const lastQ = current.q[current.q.length - 1] ?? '';
        if (lastQ.endsWith('?') && current.a.length === 0) {
          section = 'a';
          current.a.push(trimmed);
        } else {
          current.q.push(trimmed);
        }
      }
    }

    if (current && (current.q.length > 0 || current.a.length > 0)) {
      explicitItems.push(current);
    }

    const parsed = explicitItems
      .map((item, idx) => ({
        id: `qa_${Date.now()}_${idx}`,
        question: normalizeInputText(item.q.join(' '), 'text', { normalizeSmartChars }),
        answer: normalizeInputText(item.a.join(' '), 'text', { normalizeSmartChars }),
      }))
      .filter((item) => item.question.length > 0 && item.answer.length > 0);

    if (parsed.length > 0) return parsed;
  }

  // Fallback: split by blank lines, where first line of block is question and rest is answer
  const blocks = cleaned
    .split(/\n\s*\n/)
    .map((b) =>
      b
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((b) => b.length >= 2);

  return blocks
    .map((block, idx) => ({
      id: `qa_${Date.now()}_${idx}`,
      question: normalizeInputText(block[0], 'text', { normalizeSmartChars }),
      answer: normalizeInputText(block.slice(1).join(' '), 'text', { normalizeSmartChars }),
    }))
    .filter((item) => item.question.length > 0 && item.answer.length > 0);
}

export function serializeQAToBulkText(items: QAItem[]): string {
  return items
    .map((item, idx) => `Q${idx + 1}: ${item.question}\nA${idx + 1}: ${item.answer}`)
    .join('\n\n');
}

export function deriveSnippetTitle(
  content: string,
  mode: InputMode,
  language?: string,
  qaItems?: QAItem[],
  question?: string
): string {
  if (mode === 'qa' && qaItems && qaItems.length > 0) {
    const firstQ = qaItems[0].question.trim();
    const shortQ = firstQ.length > 34 ? `${firstQ.slice(0, 34).trim()}...` : firstQ;
    return qaItems.length > 1 ? `${shortQ} (+${qaItems.length - 1})` : shortQ;
  }

  if (mode === 'code' && question && question.trim().length > 0) {
    const cleanedQ = question.trim().replace(/\s+/g, ' ');
    return cleanedQ.length > 36 ? `${cleanedQ.slice(0, 36).trim()}...` : cleanedQ;
  }

  const firstMeaningfulLine =
    content
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';

  if (!firstMeaningfulLine) {
    return mode === 'code' ? `${language ?? 'Code'} Snippet` : 'Custom Text';
  }

  const cleaned = firstMeaningfulLine.replace(/\s+/g, ' ');
  return cleaned.length > 36 ? `${cleaned.slice(0, 36).trim()}...` : cleaned;
}

/**
 * Monkeytype's Kogasa consistency formula:
 * Maps coefficient of variation (stdDev / mean) smoothly into [0, 100].
 */
export function calculateConsistency(samples: SecondSample[]): number {
  const values = samples.map((s) => s.burstWpm).filter((v) => Number.isFinite(v) && v >= 0);
  if (values.length < 2) return 100;

  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  if (mean <= 0) return 0;

  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  const stdDev = Math.sqrt(variance);
  const cov = stdDev / mean;

  const kogasa = 100 * (1 - Math.tanh(cov + Math.pow(cov, 3) / 3 + Math.pow(cov, 5) / 5));
  return Math.max(0, Math.min(100, Math.round(kogasa * 10) / 10));
}

export function formatCharDisplay(ch: string): string {
  if (ch === ' ') return 'Space';
  if (ch === '\n') return 'Enter';
  if (ch === '\t') return 'Tab';
  return ch;
}

export function calculateLiveMetrics(params: {
  charStates: CharState[];
  cursor: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  incorrectKeystrokes: number;
  elapsedMs: number;
  totalChars: number;
}): LiveMetrics {
  const {
    charStates,
    cursor,
    totalKeystrokes,
    correctKeystrokes,
    incorrectKeystrokes,
    elapsedMs,
    totalChars,
  } = params;

  const elapsedSec = Math.max(0, elapsedMs / 1000);
  const elapsedMin = elapsedSec / 60;

  let correctChars = 0;
  let activeTypedChars = 0;
  for (let i = 0; i < cursor && i < charStates.length; i++) {
    if (charStates[i] === 'correct') {
      correctChars++;
      activeTypedChars++;
    } else if (charStates[i] === 'incorrect') {
      activeTypedChars++;
    }
  }

  const wpm = elapsedMin > 0.002 ? Math.round((correctChars / 5) / elapsedMin) : 0;
  const rawWpm = elapsedMin > 0.002 ? Math.round((totalKeystrokes / 5) / elapsedMin) : 0;
  const cpm = elapsedMin > 0.002 ? Math.round(correctChars / elapsedMin) : 0;
  const accuracy =
    totalKeystrokes > 0 ? Math.round((correctKeystrokes / totalKeystrokes) * 1000) / 10 : 100;
  const progress = totalChars > 0 ? Math.min(100, Math.round((cursor / totalChars) * 100)) : 0;

  return {
    wpm,
    rawWpm,
    cpm,
    accuracy,
    elapsedSec,
    errors: incorrectKeystrokes,
    progress,
    typedCount: activeTypedChars,
    totalCount: totalChars,
  };
}

/**
 * Computes exact per-second time-series directly from timestamped keystrokes
 * so short tests, fast bursts, and final partial seconds always graph accurately.
 */
function buildAccurateTimeSeries(
  keystrokes: KeystrokeLog[],
  durationMs: number
): SecondSample[] {
  const durationSec = Math.max(1, durationMs / 1000);
  const totalSeconds = Math.max(1, Math.ceil(durationSec));
  const samples: SecondSample[] = [];

  let cumulativeCorrect = 0;
  let cumulativeTotal = 0;
  let kIdx = 0;

  for (let sec = 1; sec <= totalSeconds; sec++) {
    const isLast = sec === totalSeconds;
    const binEndMs = isLast ? durationMs + 1 : sec * 1000;
    const binDurationSec = isLast ? Math.max(0.25, durationSec - (sec - 1)) : 1;
    const elapsedMin = (isLast ? durationSec : sec) / 60;

    let binKeys = 0;
    let binErrors = 0;

    while (kIdx < keystrokes.length && keystrokes[kIdx].timestampMs <= binEndMs) {
      const k = keystrokes[kIdx];
      cumulativeTotal++;
      binKeys++;
      if (k.isCorrect) {
        cumulativeCorrect++;
      } else {
        binErrors++;
      }
      kIdx++;
    }

    const wpm = elapsedMin > 0 ? Math.round((cumulativeCorrect / 5) / elapsedMin) : 0;
    const raw = elapsedMin > 0 ? Math.round((cumulativeTotal / 5) / elapsedMin) : 0;
    const burstWpm = Math.round((binKeys / 5) / (binDurationSec / 60));

    samples.push({
      second: isLast && durationSec < totalSeconds - 0.15 ? Number(durationSec.toFixed(1)) : sec,
      wpm: Math.max(0, wpm),
      raw: Math.max(0, raw),
      errors: binErrors,
      burstWpm: Math.max(0, burstWpm),
    });
  }

  return samples;
}

export function buildTypingResult(params: {
  text: string;
  charStates: CharState[];
  typedChars: string[];
  hadErrorAt: boolean[];
  keystrokes: KeystrokeLog[];
  samples?: SecondSample[];
  backspaces: number;
  durationMs: number;
  cursor: number;
  qaItems?: QAItem[];
}): TypingResult {
  const {
    text,
    charStates,
    typedChars,
    hadErrorAt,
    keystrokes,
    backspaces,
    durationMs,
    cursor,
    qaItems,
  } = params;

  const durationSec = Math.max(0.1, durationMs / 1000);
  const durationMin = durationSec / 60;

  let correct = 0;
  let incorrect = 0;
  let corrected = 0;
  let missed = 0;

  for (let i = 0; i < text.length; i++) {
    const state = charStates[i];
    if (i >= cursor || state === 'untyped') {
      missed++;
    } else if (state === 'correct') {
      correct++;
      if (hadErrorAt[i]) corrected++;
    } else if (state === 'incorrect') {
      incorrect++;
    }
  }

  const totalKeystrokes = keystrokes.length;
  const correctKeystrokes = keystrokes.filter((k) => k.isCorrect).length;
  const incorrectKeystrokes = totalKeystrokes - correctKeystrokes;

  const wpm = Math.round(((correct / 5) / durationMin) * 10) / 10;
  const rawWpm = Math.round(((totalKeystrokes / 5) / durationMin) * 10) / 10;
  const cpm = Math.round(correct / durationMin);
  const accuracy =
    totalKeystrokes > 0 ? Math.round((correctKeystrokes / totalKeystrokes) * 1000) / 10 : 100;
  const attempted = correct + incorrect;
  const netAccuracy = attempted > 0 ? Math.round((correct / attempted) * 1000) / 10 : 100;

  const validLatencies = keystrokes
    .slice(1)
    .map((k) => k.latencyMs)
    .filter((ms) => ms > 0 && ms < 4000);

  const avgLatencyMs =
    validLatencies.length > 0
      ? Math.round(validLatencies.reduce((a, b) => a + b, 0) / validLatencies.length)
      : 0;
  const fastestLatencyMs = validLatencies.length > 0 ? Math.round(Math.min(...validLatencies)) : 0;
  const slowestLatencyMs = validLatencies.length > 0 ? Math.round(Math.max(...validLatencies)) : 0;

  const keyMap = new Map<
    string,
    {
      misses: number;
      attempts: number;
      latencySum: number;
      latencyCount: number;
      wrongCounts: Record<string, number>;
    }
  >();

  for (let i = 0; i < keystrokes.length; i++) {
    const k = keystrokes[i];
    let entry = keyMap.get(k.expected);
    if (!entry) {
      entry = { misses: 0, attempts: 0, latencySum: 0, latencyCount: 0, wrongCounts: {} };
      keyMap.set(k.expected, entry);
    }
    entry.attempts++;
    if (i > 0 && k.latencyMs > 0 && k.latencyMs < 4000) {
      entry.latencySum += k.latencyMs;
      entry.latencyCount++;
    }
    if (!k.isCorrect) {
      entry.misses++;
      entry.wrongCounts[k.typed] = (entry.wrongCounts[k.typed] ?? 0) + 1;
    }
  }

  const weakKeys: CharErrorBreakdown[] = Array.from(keyMap.entries())
    .filter(([, data]) => data.misses > 0)
    .map(([char, data]) => {
      const topWrong =
        Object.entries(data.wrongCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      return {
        char,
        displayLabel: formatCharDisplay(char),
        misses: data.misses,
        attempts: data.attempts,
        accuracy: Math.round(((data.attempts - data.misses) / data.attempts) * 100),
        avgLatencyMs:
          data.latencyCount > 0 ? Math.round(data.latencySum / data.latencyCount) : 0,
        commonMistake: topWrong ? formatCharDisplay(topWrong) : null,
      };
    })
    .sort((a, b) => b.misses - a.misses || a.accuracy - b.accuracy)
    .slice(0, 12);

  // Build exact deterministic per-second time series from keystroke timestamps
  const accurateSamples = buildAccurateTimeSeries(keystrokes, durationMs);
  const consistency = calculateConsistency(accurateSamples);

  // Compute per-question summary when in Exam Q&A mode
  let qaBreakdown: QAResultSummary[] | undefined;
  if (qaItems && qaItems.length > 0) {
    qaBreakdown = [];
    let offset = 0;
    for (let qIdx = 0; qIdx < qaItems.length; qIdx++) {
      const qa = qaItems[qIdx];
      const len = qa.answer.length;
      const start = offset;
      const end = offset + len;

      let qCorrect = 0;
      let qErrors = 0;
      for (let i = start; i < end && i < charStates.length; i++) {
        if (charStates[i] === 'correct') qCorrect++;
        if (hadErrorAt[i] || charStates[i] === 'incorrect') qErrors++;
      }

      const qAcc = len > 0 ? Math.max(0, Math.round(((len - qErrors) / len) * 100)) : 100;
      qaBreakdown.push({
        question: qa.question,
        answer: qa.answer,
        accuracy: qAcc,
        errors: qErrors,
        correctChars: qCorrect,
        totalChars: len,
      });

      // +1 for the '\n' separator between answers in combined content
      offset = end + 1;
    }
  }

  const charStats: CharStats = {
    correct,
    incorrect,
    corrected,
    missed,
    totalKeystrokes,
    correctKeystrokes,
    incorrectKeystrokes,
    backspaces,
  };

  return {
    id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    completedAt: Date.now(),
    wpm,
    rawWpm,
    cpm,
    accuracy,
    netAccuracy,
    consistency,
    durationSec: Math.round(durationSec * 10) / 10,
    charStats,
    avgLatencyMs,
    fastestLatencyMs,
    slowestLatencyMs,
    samples: accurateSamples,
    weakKeys,
    finalCharStates: [...charStates],
    finalTypedChars: [...typedChars],
    qaBreakdown,
  };
}

export type TimeGroup = 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older';

export function getTimeGroup(timestamp: number): TimeGroup {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 7 * 24 * 60 * 60 * 1000;

  if (timestamp >= startOfToday) return 'Today';
  if (timestamp >= startOfYesterday) return 'Yesterday';
  if (timestamp >= startOfWeek) return 'Previous 7 Days';
  return 'Older';
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins === 0) return `${rem}s`;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}
