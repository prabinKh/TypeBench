import React, { useMemo } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  Code2,
  Flame,
  Keyboard,
  Play,
  Plus,
  Swords,
  Zap,
} from 'lucide-react';
import { HistoryItem, UserProfile } from '../types/typing';
import { NavDestination } from './Sidebar';

interface HomeViewProps {
  history: HistoryItem[];
  profile: UserProfile;
  totalDsaCount: number;
  completedDsaCount: number;
  dueReviewCount: number;
  onNavigate: (dest: NavDestination) => void;
  onStartPrimaryPractice: () => void;
  onSelectHistoryItem: (item: HistoryItem) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  history,
  profile,
  totalDsaCount,
  completedDsaCount,
  dueReviewCount,
  onNavigate,
  onStartPrimaryPractice,
  onSelectHistoryItem,
}) => {
  const peakWpm = useMemo(() => {
    let best = 0;
    for (const h of history) {
      if (h.bestWpm !== null && h.bestWpm > best) best = h.bestWpm;
    }
    return best > 0 ? Math.round(best) : null;
  }, [history]);

  const recentSnippets = useMemo(() => history.slice(0, 3), [history]);

  const totalSessions = profile.sessionHistory.length;

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1160px] flex-col gap-10 px-4 py-7 sm:px-6 sm:py-9 md:px-10 md:py-11">
      {/* Hero Section */}
      <section className="space-y-6 border-b border-[var(--border-hairline)] pb-8 sm:pb-10">
        <div className="max-w-3xl space-y-4">
          <div className="text-xs font-semibold tracking-wide text-[var(--accent)]">
            TypeBench · Developer &amp; Exam Typing Studio
          </div>
          <h1
            className="font-bold tracking-tight text-[var(--text-strong)] leading-[1.12]"
            style={{
              fontSize: 'clamp(1.85rem, 4vw, 3.15rem)',
              textWrap: 'balance',
            }}
          >
            Master code, DSA algorithms, and exam recall at full typing speed.
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-muted)] sm:text-base">
            TypeBench combines zero-lag character-by-character typing telemetry with a 1,290-problem sequential DSA curriculum, progressive blind exam memorization, spaced repetition reviews, and instant auto-matched live races.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={onStartPrimaryPractice}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[44px] sm:w-auto"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>{history.length > 0 ? 'Continue Practicing' : 'Start Typing Test'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('packs')}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-2.5 text-sm font-medium text-[var(--text-strong)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[44px] sm:w-auto"
          >
            <Code2 className="h-4 w-4 text-[var(--accent)]" />
            <span>Explore {totalDsaCount.toLocaleString()} DSA Problems</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('race')}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[44px] sm:w-auto"
          >
            <Swords className="h-4 w-4 text-[var(--accent)]" />
            <span>Auto-Join Live Race</span>
          </button>
        </div>

        {/* Live Workspace Metrics Strip (Unboxed Tabular Figures) */}
        <div className="grid grid-cols-2 gap-4 pt-4 sm:grid-cols-4 lg:gap-8">
          <div className="space-y-0.5">
            <div className="text-xs text-[var(--text-muted)]">DSA Curriculum</div>
            <div className="text-xl font-bold text-[var(--text-strong)] tabular-nums sm:text-2xl">
              {completedDsaCount}{' '}
              <span className="text-sm font-normal text-[var(--text-muted)]">
                / {totalDsaCount.toLocaleString()} solved
              </span>
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-[var(--text-muted)]">Peak Typing Speed</div>
            <div className="text-xl font-bold text-[var(--accent)] tabular-nums sm:text-2xl">
              {peakWpm !== null ? `${peakWpm} WPM` : '—'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-[var(--text-muted)]">Due SRS Reviews</div>
            <div className="text-xl font-bold text-[var(--text-strong)] tabular-nums sm:text-2xl">
              {dueReviewCount}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-[var(--text-muted)]">Completed Runs</div>
            <div className="text-xl font-bold text-[var(--text-strong)] tabular-nums sm:text-2xl">
              {totalSessions}
            </div>
          </div>
        </div>
      </section>

      {/* All Features Overview Cards (Asymmetric Bento Grid — Every Card Interactive) */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[var(--text-strong)] sm:text-xl">
              Everything inside TypeBench
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)] sm:text-sm">
              Select any workspace below to jump right in.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {/* Card 1: DSA Algorithm Tracks (Featured Wide Card) */}
          <button
            type="button"
            onClick={() => onNavigate('packs')}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6 md:col-span-2"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Code2 className="h-4 w-4 text-[var(--accent)]" />
                  <span>01. Algorithm Curriculum</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{totalDsaCount.toLocaleString()} Problems</span>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>

              <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                DSA Questions by Algorithm with Sequential Lock
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                Practice Arrays, Binary Search, Recursion, Linked Lists, Trees, Graphs, Dynamic Programming, and Bit Manipulation in strict synchronous order — each problem unlocks only when the previous step finishes with 0 errors. Add your own custom algorithms and problems anytime.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[var(--accent)]">
              <span>Open DSA Packs</span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)] tabular-nums">
                {completedDsaCount} / {totalDsaCount.toLocaleString()} completed
              </span>
            </div>
          </button>

          {/* Card 2: Instant Live Multiplayer Race */}
          <button
            type="button"
            onClick={() => onNavigate('race')}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Swords className="h-4 w-4 text-[var(--accent)]" />
                  <span>02. Live Matchmaking</span>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>

              <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                Auto-Join Live Race Rooms
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                Click Live Race to automatically enter an active room with a synced 10-second start countdown. Race head-to-head against online users with live progress bars and podium rankings, or host a private code room.
              </p>
            </div>

            <div className="text-xs font-medium text-[var(--accent)]">
              Join 10s Auto-Match Race
            </div>
          </button>

          {/* Card 3: Custom Code, Q&A & Text Input */}
          <button
            type="button"
            onClick={() => onNavigate('input')}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Plus className="h-4 w-4 text-[var(--accent)]" />
                  <span>03. Custom Studio</span>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>

              <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                Custom Code, Exam Q&amp;A &amp; Text
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                Paste your own source code with live JavaScript/Python execution and expected output verification, add multi-question exam Q&amp;A sets, import study PDFs or notes, or practice plain prose.
              </p>
            </div>

            <div className="text-xs font-medium text-[var(--accent)]">
              Create Custom Session
            </div>
          </button>

          {/* Card 4: SRS Queue & Progressive Blind Recall */}
          <button
            type="button"
            onClick={() => onNavigate('review')}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Brain className="h-4 w-4 text-[var(--accent)]" />
                  <span>04. Exam Retention</span>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>

              <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                Spaced Repetition &amp; Blind Recall
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                Move from Full visibility to Fade and Blind memory recall while Anki-style scheduling automatically brings back your hardest questions and snippets on day 1, 3, and 7.
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
              <span>Open SRS Queue</span>
              {dueReviewCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {dueReviewCount} due now
                  </span>
                </>
              )}
            </div>
          </button>

          {/* Card 5: Smooth Caret & Weak-Key Analytics */}
          <button
            type="button"
            onClick={onStartPrimaryPractice}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Keyboard className="h-4 w-4 text-[var(--accent)]" />
                  <span>05. Precision Engine</span>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
              </div>

              <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                Smooth Caret, Audio &amp; Weak-Key Drills
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                Monkeytype-grade DOM-measured smooth caret, per-character latency charts, targeted Weak-Key Drills for mistyped symbols, syntax highlighting, 4 color themes, and mechanical switch sound profiles.
              </p>
            </div>

            <div className="text-xs font-medium text-[var(--accent)]">
              Launch Typing Arena
            </div>
          </button>

          {/* Card 6: Streaks, Heatmap & Account Sync */}
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="group flex flex-col justify-between gap-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left transition-colors hover:border-[var(--accent)] sm:p-6 md:col-span-2 lg:col-span-3"
          >
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Flame className="h-4 w-4 text-[var(--accent)]" />
                  <span>06. Progress &amp; Consistency</span>
                  <span aria-hidden="true">·</span>
                  <span>Daily Heatmap &amp; Shareable Results</span>
                </div>
                <h3 className="text-base font-semibold text-[var(--text-strong)] sm:text-lg">
                  Practice Streaks, Activity Heatmap &amp; Account Sync
                </h3>
                <p className="max-w-2xl text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
                  Visualize your daily typing habit on a GitHub-style calendar heatmap, monitor 30-day WPM and accuracy trends, set daily session goals, and sign in to preserve your solved DSA progress.
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
                <span>View Streaks &amp; Stats</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Quick Resume Recent History */}
      {recentSnippets.length > 0 && (
        <section className="space-y-3 border-t border-[var(--border-hairline)] pt-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-strong)]">
              Recent Practice Sessions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('input')}
              className="text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Add New Snippet
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentSnippets.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectHistoryItem(item)}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--accent)]"
              >
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  {item.mode === 'code' ? (
                    <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  ) : item.mode === 'qa' ? (
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  )}
                  <span className="truncate">
                    {item.mode === 'code'
                      ? item.language ?? 'Code'
                      : item.mode === 'qa'
                        ? `${item.qaItems?.length ?? 1} Q&As`
                        : 'Text'}
                  </span>
                </div>

                <div className="truncate text-sm font-semibold text-[var(--text-strong)]">
                  {item.title}
                </div>

                <div className="text-xs text-[var(--text-muted)] tabular-nums">
                  {item.bestWpm !== null
                    ? `Best ${Math.round(item.bestWpm)} WPM · ${Math.round(item.bestAccuracy ?? 100)}%`
                    : `${item.content.length} chars · Ready to start`}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
