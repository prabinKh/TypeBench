import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  EyeOff,
  Plus,
  RotateCcw,
  Target,
  Terminal,
} from 'lucide-react';
import { formatCharDisplay } from '../engine/typingMetrics';
import {
  downloadShareableResultCard,
  formatSrsDueLabel,
} from '../engine/weakKeyDrill';
import {
  CharErrorBreakdown,
  HistoryItem,
  InputMode,
  RecallLevel,
  TypingResult,
} from '../types/typing';

interface ResultsDashboardProps {
  item: HistoryItem;
  result: TypingResult;
  nextDsaProblemTitle?: string | null;
  onStartNextDsaProblem?: () => void;
  onRepeat: () => void;
  onAddNew: () => void;
  onStartWeakKeyDrill: (weakKeys: CharErrorBreakdown[], sourceMode: InputMode) => void;
  onAdvanceRecall: (nextLevel: RecallLevel) => void;
}

interface ChartPoint {
  second: number;
  wpm: number;
  raw: number;
  errors: number;
  burstWpm: number;
  x: number;
  yWpm: number;
  yRaw: number;
}

function buildSmoothPath(
  pts: { x: number; y: number }[],
  minY: number,
  maxY: number
): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
  }

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }

  return d;
}

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({
  item,
  result,
  nextDsaProblemTitle,
  onStartNextDsaProblem,
  onRepeat,
  onAddNew,
  onStartWeakKeyDrill,
  onAdvanceRecall,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const chart = useMemo(() => {
    const width = 920;
    const height = 240;
    const padLeft = 48;
    const padRight = 24;
    const padTop = 20;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const rawSamples = result.samples;
    const samples =
      rawSamples.length >= 2
        ? rawSamples
        : rawSamples.length === 1
          ? [
              {
                second: 0,
                wpm: rawSamples[0].wpm,
                raw: rawSamples[0].raw,
                errors: 0,
                burstWpm: rawSamples[0].burstWpm,
              },
              rawSamples[0],
            ]
          : [
              {
                second: 0,
                wpm: Math.round(result.wpm),
                raw: Math.round(result.rawWpm),
                errors: 0,
                burstWpm: Math.round(result.rawWpm),
              },
              {
                second: Math.max(1, Number(result.durationSec.toFixed(1))),
                wpm: Math.round(result.wpm),
                raw: Math.round(result.rawWpm),
                errors: result.charStats.incorrectKeystrokes,
                burstWpm: Math.round(result.rawWpm),
              },
            ];

    const peakSpeed = Math.max(30, ...samples.map((s) => Math.max(s.wpm, s.raw)));
    const stepSize = peakSpeed > 120 ? 30 : 20;
    const yMax = Math.ceil((peakSpeed + 8) / stepSize) * stepSize;

    const points: ChartPoint[] = samples.map((s, idx) => {
      const ratio = samples.length === 1 ? 0.5 : idx / (samples.length - 1);
      const x = padLeft + ratio * plotW;
      const yWpm = padTop + plotH - (Math.min(s.wpm, yMax) / yMax) * plotH;
      const yRaw = padTop + plotH - (Math.min(s.raw, yMax) / yMax) * plotH;
      return { ...s, x, yWpm, yRaw };
    });

    const wpmPath = buildSmoothPath(
      points.map((p) => ({ x: p.x, y: p.yWpm })),
      padTop,
      padTop + plotH
    );
    const rawPath = buildSmoothPath(
      points.map((p) => ({ x: p.x, y: p.yRaw })),
      padTop,
      padTop + plotH
    );

    const areaPath =
      points.length >= 2
        ? `${wpmPath} L ${points[points.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      value: Math.round(yMax * t),
      y: padTop + plotH - t * plotH,
    }));

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      points,
      wpmPath,
      rawPath,
      areaPath,
      yTicks,
    };
  }, [result]);

  const hoveredPoint = hoveredIdx !== null ? chart.points[hoveredIdx] ?? null : null;

  const handleCopySummary = async () => {
    const modeLabel =
      item.mode === 'code'
        ? item.language ?? 'Code'
        : item.mode === 'qa'
          ? `Exam Q&A (${item.qaItems?.length ?? 1} questions)`
          : 'Normal Text';

    const summary = [
      `TypeBench Result — ${item.title}`,
      `Mode: ${modeLabel}`,
      `WPM: ${Math.round(result.wpm)} (Raw: ${Math.round(result.rawWpm)}) | Accuracy: ${result.accuracy.toFixed(1)}% | Consistency: ${result.consistency.toFixed(1)}%`,
      `Characters: ${result.charStats.correct} correct / ${result.charStats.incorrect} wrong / ${result.charStats.corrected} fixed / ${result.charStats.missed} missed`,
      `Time: ${result.durationSec.toFixed(1)}s | Avg Key Latency: ${result.avgLatencyMs}ms`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked gracefully
    }
  };

  const reviewChars = useMemo(() => Array.from(item.content), [item.content]);
  const srsDue = formatSrsDueLabel(item.srsNextReviewAt);

  const modeLabel =
    item.mode === 'code'
      ? item.language ?? 'Programming Code'
      : item.mode === 'qa'
        ? `Exam Q&A · ${item.qaItems?.length ?? 1} ${(item.qaItems?.length ?? 1) === 1 ? 'Question' : 'Questions'}`
        : 'Normal Text';

  const nextRecallSuggestion: { level: RecallLevel; label: string; desc: string } | null =
    result.accuracy >= 94
      ? (result.recallLevel ?? 'full') === 'full'
        ? {
            level: 'fade',
            label: 'Try Fade 40% Recall',
            desc: 'You nailed this run — blur 40% of key words next to strengthen active recall.',
          }
        : result.recallLevel === 'fade'
          ? {
              level: 'blind',
              label: 'Try Blind Recall',
              desc: 'Ready for exam conditions — type the answer purely from memory.',
            }
          : null
      : null;

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-4 py-5 sm:gap-7 sm:px-6 sm:py-8 md:px-10">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <span>Performance Summary</span>
            <span aria-hidden="true">·</span>
            <span>{modeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Attempt #{Math.max(1, item.attempts)}</span>
            {item.srsNextReviewAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--accent)]">Next SRS review: {srsDue.label}</span>
              </>
            )}
          </div>
          <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight text-[var(--text-strong)]">
            {item.title}
          </h1>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => downloadShareableResultCard(item, result)}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px] sm:px-3.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>Share Card</span>
          </button>

          <button
            type="button"
            onClick={handleCopySummary}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px] sm:px-3.5"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                <span>Copy Summary</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onAddNew}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px] sm:px-3.5"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
            <span>New Input</span>
          </button>

          <button
            type="button"
            onClick={onRepeat}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px] sm:px-4"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />
            <span>Repeat Test</span>
          </button>
        </div>
      </div>

      {/* Synchronous DSA Next Problem Unlocked Banner */}
      {nextDsaProblemTitle && onStartNextDsaProblem && result.charStats.incorrect === 0 && result.charStats.missed === 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--success)]/50 bg-[var(--bg-elevated)] px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
          <div className="text-xs text-[var(--text-primary)]">
            <span className="font-semibold text-[var(--success)]">DSA Problem Completed! </span>
            Next synchronous problem in <strong className="text-[var(--text-strong)]">{item.dsaCategory}</strong> is now unlocked.
          </div>
          <button
            type="button"
            onClick={onStartNextDsaProblem}
            className="flex min-h-[42px] w-full items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px] sm:w-auto"
          >
            <span className="truncate">Start Next: {nextDsaProblemTitle} →</span>
          </button>
        </div>
      )}

      {/* Progressive Recall Step-Up Suggestion */}
      {nextRecallSuggestion && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-3 min-w-0">
            <EyeOff className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <div className="text-xs text-[var(--text-primary)]">
              <span className="font-semibold text-[var(--text-strong)]">Memory Step-Up: </span>
              {nextRecallSuggestion.desc}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onAdvanceRecall(nextRecallSuggestion.level)}
            className="flex min-h-[42px] w-full items-center justify-center rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px] sm:w-auto"
          >
            {nextRecallSuggestion.label}
          </button>
        </div>
      )}

      {/* Primary KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Net Speed</div>
          <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold tracking-tight text-[var(--accent)] sm:text-4xl">
              {Math.round(result.wpm)}
            </span>
            <span className="text-xs font-medium text-[var(--text-muted)] sm:text-sm">WPM</span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {result.cpm} characters / min
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Accuracy</div>
          <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-4xl">
              {result.accuracy.toFixed(1)}%
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {result.charStats.correctKeystrokes} of {result.charStats.totalKeystrokes} keystrokes
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Raw Speed &amp; Consistency</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-4xl">
              {Math.round(result.rawWpm)}
            </span>
            <span className="text-xs font-medium text-[var(--text-muted)] sm:text-sm">raw</span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            Consistency {result.consistency.toFixed(0)}%
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Time &amp; Key Rhythm</div>
          <div className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-4xl">
              {result.durationSec.toFixed(1)}s
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {result.avgLatencyMs} ms avg · {result.fastestLatencyMs} ms fastest
          </div>
        </div>
      </div>

      {/* Full-Width Interactive Speed & Errors Chart */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-[var(--text-muted)]">
            <span className="text-sm font-semibold text-[var(--text-strong)]">
              Speed &amp; Errors Over Time
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 rounded-full bg-[var(--accent)]" />
              <span>Net WPM</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[var(--text-muted)]" />
              <span>Raw WPM</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-[var(--error)]" />
              <span>Error</span>
            </span>
          </div>

          <div className="min-h-[18px] text-xs font-medium text-[var(--text-primary)] tabular-nums">
            {hoveredPoint ? (
              <span>
                Second {hoveredPoint.second}s ·{' '}
                <span className="text-[var(--accent)]">{hoveredPoint.wpm} WPM</span> · Raw{' '}
                {hoveredPoint.raw} · Burst {hoveredPoint.burstWpm} ·{' '}
                <span className={hoveredPoint.errors > 0 ? 'text-[var(--error)]' : ''}>
                  {hoveredPoint.errors} {hoveredPoint.errors === 1 ? 'error' : 'errors'}
                </span>
              </span>
            ) : (
              <span className="text-[var(--text-muted)]">
                Hover over the graph to inspect each second
              </span>
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          className="h-[240px] w-full overflow-visible"
          onMouseLeave={() => setHoveredIdx(null)}
          role="img"
          aria-label="Words per minute and errors over time"
        >
          <defs>
            <linearGradient id="wpmAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {chart.yTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={chart.padLeft}
                y1={tick.y}
                x2={chart.width - chart.padRight}
                y2={tick.y}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={chart.padLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="11"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {tick.value}
              </text>
            </g>
          ))}

          {chart.areaPath && <path d={chart.areaPath} fill="url(#wpmAreaGrad)" />}
          {chart.rawPath && (
            <path
              d={chart.rawPath}
              fill="none"
              stroke="var(--text-muted)"
              strokeWidth="1.75"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
          )}
          {chart.wpmPath && (
            <path
              d={chart.wpmPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {chart.points.map((pt, idx) =>
            pt.errors > 0 ? (
              <g key={`err-${idx}`} transform={`translate(${pt.x}, ${pt.yWpm})`}>
                <circle r="4.5" fill="var(--error)" stroke="var(--bg-surface)" strokeWidth="1.5" />
              </g>
            ) : null
          )}

          {hoveredPoint && (
            <g>
              <line
                x1={hoveredPoint.x}
                y1={chart.padTop}
                x2={hoveredPoint.x}
                y2={chart.padTop + chart.plotH}
                stroke="var(--text-subtle)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle cx={hoveredPoint.x} cy={hoveredPoint.yRaw} r="3.5" fill="var(--text-muted)" />
              <circle
                cx={hoveredPoint.x}
                cy={hoveredPoint.yWpm}
                r="5"
                fill="var(--accent)"
                stroke="var(--bg-canvas)"
                strokeWidth="2"
              />
            </g>
          )}

          {chart.points.map((pt, idx) => {
            const step = Math.max(1, Math.ceil(chart.points.length / 12));
            if (idx !== 0 && idx !== chart.points.length - 1 && idx % step !== 0) {
              return null;
            }
            return (
              <text
                key={`x-${idx}`}
                x={pt.x}
                y={chart.height - 8}
                textAnchor="middle"
                fill="var(--text-muted)"
                fontSize="11"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {pt.second}s
              </text>
            );
          })}

          {chart.points.map((pt, idx) => {
            const sliceW = chart.plotW / Math.max(1, chart.points.length);
            return (
              <rect
                key={`hit-${idx}`}
                x={Math.max(chart.padLeft, pt.x - sliceW / 2)}
                y={chart.padTop}
                width={sliceW}
                height={chart.plotH}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
            );
          })}
        </svg>
      </div>

      {/* Character & Keystroke Breakdown Row */}
      <div className="grid grid-cols-2 gap-6 border-y border-[var(--border-hairline)] py-5 sm:grid-cols-5 tabular-nums">
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">Correct Characters</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text-strong)]">
            {result.charStats.correct}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">Incorrect Left</div>
          <div
            className={`mt-1 text-2xl font-semibold ${
              result.charStats.incorrect > 0 ? 'text-[var(--error)]' : 'text-[var(--text-strong)]'
            }`}
          >
            {result.charStats.incorrect}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">Fixed Mistakes</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--accent)]">
            {result.charStats.corrected}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">Missed / Unfinished</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text-muted)]">
            {result.charStats.missed}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium text-[var(--text-muted)]">Backspaces Used</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text-strong)]">
            {result.charStats.backspaces}
          </div>
        </div>
      </div>

      {/* Exam Q&A Per-Question Accuracy Breakdown */}
      {item.mode === 'qa' && result.qaBreakdown && result.qaBreakdown.length > 0 && (
        <div>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-base font-semibold text-[var(--text-strong)]">
              Exam Question Breakdown
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              Accuracy per question in this exam set
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {result.qaBreakdown.map((qa, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 pr-4">
                  <div className="text-xs font-semibold text-[var(--accent)]">
                    Question {idx + 1}
                  </div>
                  <div className="mt-0.5 text-sm font-medium text-[var(--text-strong)]">
                    {qa.question}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-5 text-xs tabular-nums">
                  <div>
                    <span className="text-[var(--text-muted)]">Accuracy </span>
                    <span className="font-semibold text-[var(--text-strong)]">{qa.accuracy}%</span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Errors </span>
                    <span
                      className={`font-semibold ${
                        qa.errors > 0 ? 'text-[var(--error)]' : 'text-[var(--text-strong)]'
                      }`}
                    >
                      {qa.errors}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Verified Programming Output */}
      {item.mode === 'code' &&
        item.expectedOutput &&
        result.charStats.incorrect === 0 &&
        result.charStats.missed === 0 && (
          <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--text-strong)]">
              <Terminal className="h-4 w-4 text-[var(--accent)]" />
              <span>Verified Program Output</span>
            </div>
            <pre className="bg-[var(--bg-terminal)] px-4 py-3.5 font-typing text-sm leading-relaxed text-[#E6E5DC] whitespace-pre-wrap break-words">
              {item.expectedOutput}
            </pre>
          </div>
        )}

      {/* Deep Diagnostics Split: Weak Keys Table + Readable Text/Code Review */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-strong)]">Mistyped Keys</h2>
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {result.charStats.incorrectKeystrokes} wrong of {result.charStats.totalKeystrokes}{' '}
                keystrokes
              </span>
            </div>

            {result.weakKeys.length > 0 && (
              <button
                type="button"
                onClick={() => onStartWeakKeyDrill(result.weakKeys, item.mode)}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[34px] sm:w-auto"
              >
                <Target className="h-3.5 w-3.5" />
                <span>Practice My Weak Keys</span>
              </button>
            )}
          </div>

          {result.weakKeys.length === 0 ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-9 text-center">
              <p className="text-sm font-semibold text-[var(--text-strong)]">
                Zero wrong keystrokes
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Every single character in this run was struck accurately on the first press.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <table className="w-full min-w-[420px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="px-4 py-3 font-medium">Expected Key</th>
                    <th className="px-3 py-3 text-right font-medium">Misses</th>
                    <th className="px-3 py-3 text-right font-medium">Accuracy</th>
                    <th className="px-3 py-3 text-right font-medium">Avg Speed</th>
                    <th className="px-4 py-3 text-right font-medium">Typed Instead</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                  {result.weakKeys.map((wk) => (
                    <tr key={wk.char} className="hover:bg-[var(--bg-elevated)]">
                      <td className="px-4 py-2.5 font-typing text-sm font-semibold text-[var(--text-strong)]">
                        {wk.displayLabel}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-[var(--error)]">
                        {wk.misses}
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--text-primary)]">
                        {wk.accuracy}%
                      </td>
                      <td className="px-3 py-2.5 text-right text-[var(--text-muted)]">
                        {wk.avgLatencyMs} ms
                      </td>
                      <td className="px-4 py-2.5 text-right font-typing font-medium text-[var(--accent)]">
                        {wk.commonMistake ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Typed Text / Word Accuracy Review — Clean Readable Font */}
        <div>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-base font-semibold text-[var(--text-strong)]">
              Typed Text Review
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              Hover red letters to see what you typed
            </span>
          </div>

          <div
            className={`max-h-[300px] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-5 leading-7 whitespace-pre-wrap break-words ${
              item.mode === 'code'
                ? 'font-typing text-sm'
                : 'font-ui text-[15px] tracking-[0.01em]'
            }`}
          >
            {reviewChars.map((ch, idx) => {
              const st = result.finalCharStates[idx];
              const typed = result.finalTypedChars[idx];

              if (ch === '\n') {
                return (
                  <React.Fragment key={idx}>
                    {st === 'incorrect' && (
                      <span
                        className="font-semibold text-[var(--error)]"
                        title={`Expected Enter, typed "${formatCharDisplay(typed)}"`}
                      >
                        ↵
                      </span>
                    )}
                    {'\n'}
                  </React.Fragment>
                );
              }

              if (st === 'incorrect') {
                return (
                  <span
                    key={idx}
                    title={`Expected "${formatCharDisplay(ch)}", typed "${formatCharDisplay(typed)}"`}
                    className="rounded-sm bg-[var(--error)]/25 text-[var(--error)] underline decoration-[var(--error)]"
                  >
                    {ch === ' ' ? '·' : ch}
                  </span>
                );
              }

              if (st === 'untyped') {
                return (
                  <span key={idx} className="text-[var(--text-untyped)]">
                    {ch}
                  </span>
                );
              }

              return (
                <span key={idx} className="text-[var(--text-strong)]">
                  {ch}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
