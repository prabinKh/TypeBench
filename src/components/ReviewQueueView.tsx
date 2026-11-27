import React, { useMemo } from 'react';
import { Brain, CheckCircle2, Clock, EyeOff, Play, RotateCcw } from 'lucide-react';
import { formatSrsDueLabel } from '../engine/weakKeyDrill';
import { HistoryItem, RecallLevel } from '../types/typing';

interface ReviewQueueViewProps {
  history: HistoryItem[];
  onPracticeItem: (item: HistoryItem, recallLevel?: RecallLevel) => void;
}

export const ReviewQueueView: React.FC<ReviewQueueViewProps> = ({
  history,
  onPracticeItem,
}) => {
  const { dueNow, learning, scheduled } = useMemo(() => {
    const due: HistoryItem[] = [];
    const learn: HistoryItem[] = [];
    const later: HistoryItem[] = [];
    const now = Date.now();

    for (const item of history) {
      const isDue = item.srsNextReviewAt !== undefined && item.srsNextReviewAt <= now;
      if (isDue) {
        due.push(item);
      } else if (item.srsStage === 'learning' || (item.bestAccuracy !== null && item.bestAccuracy < 93)) {
        learn.push(item);
      } else {
        later.push(item);
      }
    }

    due.sort((a, b) => (a.srsNextReviewAt ?? 0) - (b.srsNextReviewAt ?? 0));
    learn.sort((a, b) => (a.bestAccuracy ?? 0) - (b.bestAccuracy ?? 0));
    later.sort((a, b) => (a.srsNextReviewAt ?? Infinity) - (b.srsNextReviewAt ?? Infinity));

    return { dueNow: due, learning: learn, scheduled: later };
  }, [history]);

  const renderRow = (item: HistoryItem) => {
    const dueInfo = formatSrsDueLabel(item.srsNextReviewAt);
    const modeLabel =
      item.mode === 'code'
        ? item.language ?? 'Code'
        : item.mode === 'qa'
          ? `Exam Q&A · ${item.qaItems?.length ?? 1} Qs`
          : 'Text';

    return (
      <div
        key={item.id}
        className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span>{modeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className={dueInfo.isDue ? 'font-semibold text-[var(--error)]' : 'text-[var(--accent)]'}>
              {dueInfo.label}
            </span>
            {item.srsIntervalDays ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Interval {item.srsIntervalDays}d</span>
              </>
            ) : null}
            {item.bestAccuracy !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Best {item.bestAccuracy.toFixed(1)}%</span>
              </>
            )}
          </div>
          <div className="mt-1 truncate text-sm font-semibold text-[var(--text-strong)]">
            {item.title}
          </div>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center">
          <button
            type="button"
            onClick={() => onPracticeItem(item, 'fade')}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px]"
          >
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>Fade Review</span>
          </button>
          <button
            type="button"
            onClick={() => onPracticeItem(item, 'full')}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px]"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span>Review Now</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-4 py-5 sm:gap-7 sm:px-6 sm:py-8 md:px-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
            <Brain className="h-4 w-4" />
            <span>Spaced Repetition Scheduler</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)]">
            Memory Review Queue
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Items with lower accuracy resurface in 1 day; mastered items step out to 3, 7, 14, and 30 days.
          </p>
        </div>

        <div className="flex items-center gap-6 text-xs tabular-nums">
          <div>
            <div className="text-[var(--text-muted)]">Due Now</div>
            <div className="text-xl font-bold text-[var(--error)]">{dueNow.length}</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Needs Drill</div>
            <div className="text-xl font-bold text-[var(--accent)]">{learning.length}</div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">Scheduled</div>
            <div className="text-xl font-bold text-[var(--text-strong)]">{scheduled.length}</div>
          </div>
        </div>
      </div>

      {/* Due Now Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
          <Clock className="h-4 w-4 text-[var(--error)]" />
          <span>Due for Review Now</span>
        </div>
        {dueNow.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-6 text-sm text-[var(--text-muted)]">
            All caught up — no overdue items right now. Practice any item below to strengthen retention.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {dueNow.map(renderRow)}
          </div>
        )}
      </section>

      {/* Needs Reinforcement / Learning */}
      {learning.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
            <RotateCcw className="h-4 w-4 text-[var(--accent)]" />
            <span>Learning &amp; High-Error Snippets</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {learning.map(renderRow)}
          </div>
        </section>
      )}

      {/* Scheduled / Mastered */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
          <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
          <span>Scheduled &amp; Upcoming</span>
        </div>
        {scheduled.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-6 text-sm text-[var(--text-muted)]">
            Complete a practice test to add it to your long-term spaced repetition schedule.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {scheduled.map(renderRow)}
          </div>
        )}
      </section>
    </div>
  );
};
