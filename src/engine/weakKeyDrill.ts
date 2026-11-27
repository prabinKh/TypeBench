import {
  CharErrorBreakdown,
  HistoryItem,
  InputMode,
  SrsStage,
  TypingResult,
} from '../types/typing';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Computes next Spaced Repetition (Anki-style) review schedule based on test accuracy & errors.
 */
export function computeNextSrsSchedule(
  item: HistoryItem,
  result: TypingResult
): {
  srsIntervalDays: number;
  srsNextReviewAt: number;
  srsStage: SrsStage;
  srsStreak: number;
} {
  const prevInterval = item.srsIntervalDays ?? 0;
  const prevStreak = item.srsStreak ?? 0;
  const now = Date.now();

  const needsReset = result.accuracy < 90 || result.charStats.incorrect > 0;

  if (needsReset) {
    return {
      srsIntervalDays: 1,
      srsNextReviewAt: now + 1 * DAY_MS,
      srsStage: 'learning',
      srsStreak: 0,
    };
  }

  const nextStreak = prevStreak + 1;
  let nextInterval = 1;

  if (result.accuracy >= 97) {
    if (prevInterval <= 0) nextInterval = 3;
    else if (prevInterval < 3) nextInterval = 3;
    else if (prevInterval < 7) nextInterval = 7;
    else if (prevInterval < 14) nextInterval = 14;
    else nextInterval = 30;
  } else {
    // 90% - 96.9%
    if (prevInterval <= 0) nextInterval = 1;
    else if (prevInterval < 3) nextInterval = 3;
    else if (prevInterval < 7) nextInterval = 7;
    else nextInterval = 14;
  }

  const srsStage: SrsStage =
    nextInterval >= 14 ? 'mastered' : nextInterval >= 3 ? 'review' : 'learning';

  return {
    srsIntervalDays: nextInterval,
    srsNextReviewAt: now + nextInterval * DAY_MS,
    srsStage,
    srsStreak: nextStreak,
  };
}

export function formatSrsDueLabel(nextReviewAt?: number): {
  label: string;
  isDue: boolean;
} {
  if (!nextReviewAt) return { label: 'New', isDue: false };
  const diffMs = nextReviewAt - Date.now();
  if (diffMs <= 0) return { label: 'Due now', isDue: true };
  const days = Math.ceil(diffMs / DAY_MS);
  if (days <= 1) return { label: 'In 1 day', isDue: false };
  return { label: `In ${days} days`, isDue: false };
}

const SYMBOL_TEMPLATES: Record<string, string[]> = {
  '{': ['const cfg = { id: 1, ok: true };', 'if (ready) { run({ fast: true }); }'],
  '}': ['return { count, total };', 'function step() { return { ok: 1 }; }'],
  '(': ['compute(a, b, (x) => x * 2);', 'if ((a > 0) && (b < 10)) return (a + b);'],
  ')': ['map((item) => item.trim());', 'Math.max(0, Math.min(100, score));'],
  '[': ['const arr = [1, 2, 3]; arr[0] = arr[1];', 'matrix[row][col] = items[idx];'],
  ']': ['const [first, rest] = list[0];', 'values[values.length - 1];'],
  ';': ['let sum = 0; sum += x; return sum;', 'const a = 1; const b = 2;'],
  '=': ['const next = prev === null ? 0 : prev + 1;', 'state = value !== "" ? value : "default";'],
  '>': ['const add = (a, b) => a + b;', 'items.filter((x) => x >= 10);'],
  '<': ['for (let i = 0; i < n; i++)', 'const res: Array<number> = [];'],
  ':': ['const user: { id: number; name: string } = { id: 1, name: "ada" };'],
  '_': ['const max_retry_count = get_user_state(raw_input_value);'],
  '.': ['user.profile.settings.theme.toLowerCase();'],
  ',': ['merge(alpha, beta, gamma, delta);'],
  '"': ['const msg = "hello world"; const tag = "v1";'],
  "'": ["const key = 'alpha'; const mode = 'strict';"],
  '/': ['const ratio = total / count; // average'],
  '-': ['const delta = end-time - start-time;'],
  '+': ['total += step + offset;'],
};

const WORD_BANK = [
  'algorithm', 'architecture', 'asynchronous', 'benchmark', 'callback', 'character',
  'compiler', 'concurrent', 'consistency', 'database', 'debugger', 'definition',
  'dependency', 'efficiency', 'encryption', 'evaluation', 'execution', 'framework',
  'frequency', 'function', 'gradient', 'hardware', 'heuristic', 'hierarchy',
  'immutable', 'index', 'inference', 'interface', 'iteration', 'keyboard',
  'latency', 'library', 'memory', 'metadata', 'network', 'normalize',
  'objective', 'operator', 'optimize', 'package', 'parallel', 'parameter',
  'pattern', 'pipeline', 'pointer', 'practice', 'precision', 'protocol',
  'quantum', 'query', 'queue', 'recursive', 'reference', 'register',
  'reliability', 'rendering', 'repository', 'request', 'response', 'rhythm',
  'runtime', 'schedule', 'schema', 'security', 'sequence', 'serialize',
  'session', 'signal', 'snapshot', 'software', 'solution', 'stability',
  'storage', 'stream', 'structure', 'syntax', 'system', 'template',
  'terminal', 'texture', 'thread', 'threshold', 'timeout', 'token',
  'transaction', 'transform', 'traversal', 'variable', 'vector', 'velocity',
  'verify', 'version', 'viewport', 'virtual', 'window', 'workflow', 'zero',
];

/**
 * Synthesizes a focused 30-second drill targeting the user's exact weak keys & symbols.
 */
export function generateWeakKeyDrill(
  weakKeys: CharErrorBreakdown[],
  sourceMode: InputMode
): { title: string; content: string; mode: InputMode } {
  const topTargets = weakKeys
    .map((w) => w.char)
    .filter((ch) => ch !== '\n' && ch !== ' ')
    .slice(0, 6);

  const labelList = topTargets.join(' ');
  const hasSymbols = topTargets.some((ch) => !/[a-zA-Z]/.test(ch));

  if (sourceMode === 'code' || hasSymbols) {
    const lines: string[] = [];
    for (const ch of topTargets) {
      const templates = SYMBOL_TEMPLATES[ch];
      if (templates) {
        lines.push(...templates);
      } else if (/[a-zA-Z]/.test(ch)) {
        const lower = ch.toLowerCase();
        const matches = WORD_BANK.filter((w) => w.includes(lower)).slice(0, 5);
        if (matches.length > 0) {
          lines.push(`const ${matches[0]} = "${matches.slice(1).join('_')}";`);
        }
      }
    }

    if (lines.length < 4) {
      lines.push(
        'const verify = (items: number[]) => items.filter((n) => n > 0);',
        'if (result.ok && result.count !== 0) { return result.value; }'
      );
    }

    return {
      title: `Weak Keys Drill (${labelList || 'Accuracy'})`,
      content: lines.slice(0, 6).join('\n'),
      mode: 'code',
    };
  }

  // Word-focused drill for Normal Text / Exam Q&A
  const targetLetters = topTargets.map((c) => c.toLowerCase());
  const scored = WORD_BANK.map((word) => {
    let score = 0;
    for (const t of targetLetters) {
      for (const ch of word) {
        if (ch === t) score++;
      }
    }
    return { word, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const chosen = scored.slice(0, 24).map((x) => x.word);
  const drillWords = chosen.length >= 12 ? chosen : [...chosen, ...WORD_BANK.slice(0, 18)];

  return {
    title: `Weak Keys Drill (${labelList || 'Accuracy'})`,
    content: drillWords.slice(0, 28).join(' '),
    mode: 'text',
  };
}

/**
 * Generates a crisp 1200x630 shareable PNG result card on HTML5 Canvas and triggers download.
 */
export function downloadShareableResultCard(item: HistoryItem, result: TypingResult): void {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = '#232528';
  ctx.fillRect(0, 0, width, height);

  // Inner card surface
  ctx.fillStyle = '#323437';
  ctx.beginPath();
  ctx.roundRect(40, 40, width - 80, height - 80, 24);
  ctx.fill();
  ctx.strokeStyle = '#3F4248';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Brand top-left
  ctx.font = '700 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#D1D0C5';
  ctx.fillText('Type', 92, 112);
  const typeW = ctx.measureText('Type').width;
  ctx.fillStyle = '#E2B714';
  ctx.fillText('Bench', 92 + typeW, 112);

  // Mode / Title
  const modeStr =
    item.mode === 'code'
      ? `Programming · ${item.language ?? 'Code'}`
      : item.mode === 'qa'
        ? `Exam Q&A · ${item.qaItems?.length ?? 1} Questions`
        : 'Normal Text';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#8A8D93';
  ctx.fillText(modeStr, 92, 152);

  ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#E6E5DC';
  const cleanTitle = item.title.length > 52 ? `${item.title.slice(0, 52)}...` : item.title;
  ctx.fillText(cleanTitle, 92, 192);

  // Big Hero Metrics
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#8A8D93';
  ctx.fillText('NET SPEED', 92, 268);
  ctx.fillText('ACCURACY', 370, 268);
  ctx.fillText('CONSISTENCY', 660, 268);
  ctx.fillText('TIME', 930, 268);

  const wpmStr = `${Math.round(result.wpm)}`;
  ctx.font = '700 84px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#E2B714';
  ctx.fillText(wpmStr, 92, 355);
  const wpmNumW = ctx.measureText(wpmStr).width;
  ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#9B9EA4';
  ctx.fillText('WPM', 92 + wpmNumW + 14, 355);

  ctx.font = '700 72px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#E6E5DC';
  ctx.fillText(`${result.accuracy.toFixed(1)}%`, 370, 350);
  ctx.fillText(`${result.consistency.toFixed(0)}%`, 660, 350);
  ctx.fillText(`${result.durationSec.toFixed(1)}s`, 930, 350);

  // Mini WPM Chart inside card
  const chartX = 92;
  const chartY = 400;
  const chartW = width - 184;
  const chartH = 120;

  ctx.strokeStyle = '#3E4147';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(chartX, chartY + chartH);
  ctx.lineTo(chartX + chartW, chartY + chartH);
  ctx.stroke();

  const pts = result.samples;
  if (pts.length >= 2) {
    const maxWpm = Math.max(40, ...pts.map((p) => Math.max(p.wpm, p.raw)));
    ctx.strokeStyle = '#E2B714';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const px = chartX + (idx / (pts.length - 1)) * chartW;
      const py = chartY + chartH - (p.wpm / maxWpm) * (chartH - 12);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  // Footer
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#787B80';
  ctx.fillText(
    `Raw ${Math.round(result.rawWpm)} WPM  ·  ${result.charStats.correct} correct / ${result.charStats.incorrect} errors  ·  ${result.avgLatencyMs}ms avg latency`,
    92,
    558
  );

  const link = document.createElement('a');
  link.download = `typebench-${Math.round(result.wpm)}wpm-${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
