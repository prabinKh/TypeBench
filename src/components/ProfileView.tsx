import React, { useEffect, useMemo, useState } from 'react';
import { Award, Calendar, Check, Flame, TrendingUp, User } from 'lucide-react';
import { UserProfile } from '../types/typing';

interface ProfileViewProps {
  profile: UserProfile;
  onUpdateProfile: (
    updates: Partial<Pick<UserProfile, 'displayName' | 'dailyGoalSessions' | 'plan'>>
  ) => void;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ profile, onUpdateProfile }) => {
  const [nameInput, setNameInput] = useState(profile.displayName);
  const [goalInput, setGoalInput] = useState(profile.dailyGoalSessions);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setNameInput(profile.displayName);
    setGoalInput(profile.dailyGoalSessions);
  }, [profile.displayName, profile.dailyGoalSessions]);

  const stats = useMemo(() => {
    const logs = Object.values(profile.dailyLogs);
    const totalSessions = logs.reduce((s, l) => s + l.sessions, 0);
    const totalSeconds = logs.reduce((s, l) => s + l.totalSeconds, 0);
    const peakWpm = logs.reduce((m, l) => Math.max(m, l.bestWpm), 0);

    // Current streak
    let currentStreak = 0;
    const cursor = new Date();
    const todayKey = toDateKey(cursor);
    if (!profile.dailyLogs[todayKey]) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (profile.dailyLogs[toDateKey(cursor)]?.sessions) {
      currentStreak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    // Longest streak
    const sortedKeys = Object.keys(profile.dailyLogs)
      .filter((k) => profile.dailyLogs[k].sessions > 0)
      .sort();
    let longestStreak = 0;
    let run = 0;
    let prevDate: Date | null = null;
    for (const k of sortedKeys) {
      const dt = new Date(`${k}T00:00:00`);
      if (prevDate) {
        const diffDays = Math.round((dt.getTime() - prevDate.getTime()) / (24 * 3600 * 1000));
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > longestStreak) longestStreak = run;
      prevDate = dt;
    }

    const todaySessions = profile.dailyLogs[todayKey]?.sessions ?? 0;

    return {
      totalSessions,
      totalMinutes: Math.round(totalSeconds / 60),
      peakWpm,
      currentStreak,
      longestStreak,
      todaySessions,
    };
  }, [profile.dailyLogs]);

  // 16-week (112-day) GitHub-style activity heatmap
  const heatmapWeeks = useMemo(() => {
    const today = new Date();
    const totalDays = 112;
    const days: { date: string; count: number; wpm: number }[] = [];
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = toDateKey(d);
      const log = profile.dailyLogs[key];
      days.push({
        date: key,
        count: log?.sessions ?? 0,
        wpm: log?.bestWpm ?? 0,
      });
    }

    const weeks: typeof days[] = [];
    for (let w = 0; w < 16; w++) {
      weeks.push(days.slice(w * 7, w * 7 + 7));
    }
    return weeks;
  }, [profile.dailyLogs]);

  // 30-session WPM & Accuracy trend data
  const trendSessions = useMemo(
    () => profile.sessionHistory.slice(-30),
    [profile.sessionHistory]
  );

  const trendSvg = useMemo(() => {
    if (trendSessions.length < 2) return null;
    const width = 820;
    const height = 180;
    const padL = 36;
    const padR = 16;
    const padT = 16;
    const padB = 24;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxWpm = Math.max(40, ...trendSessions.map((s) => s.wpm));

    const wpmPts = trendSessions.map((s, idx) => {
      const x = padL + (idx / (trendSessions.length - 1)) * plotW;
      const y = padT + plotH - (s.wpm / maxWpm) * plotH;
      return { x, y, wpm: s.wpm, acc: s.accuracy };
    });

    const d = wpmPts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    return { width, height, padL, padR, padT, padB, plotH, maxWpm, wpmPts, d };
  }, [trendSessions]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile({
      displayName: nameInput.trim() || 'Typist',
      dailyGoalSessions: Math.max(1, Math.min(50, Number(goalInput) || 5)),
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-4 py-5 sm:gap-7 sm:px-6 sm:py-8 md:px-10">
      {/* Header & Editable Profile Settings */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
            <User className="h-4 w-4" />
            <span>Typist Profile &amp; Habits</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-strong)]">
            {profile.displayName}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Daily practice streak, 16-week activity heatmap, and long-term WPM progression.
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="grid w-full grid-cols-2 gap-2.5 text-xs sm:flex sm:w-auto sm:flex-wrap sm:items-end">
          <label className="col-span-2 space-y-1 sm:col-span-1">
            <span className="block text-[var(--text-muted)]">Display Name</span>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={24}
              className="min-h-[40px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] sm:min-h-[36px] sm:w-40"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[var(--text-muted)]">Daily Goal</span>
            <input
              type="number"
              min={1}
              max={50}
              value={goalInput}
              onChange={(e) => setGoalInput(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] tabular-nums outline-none focus:border-[var(--accent)] sm:min-h-[36px] sm:w-20"
            />
          </label>
          <button
            type="submit"
            className="flex min-h-[40px] items-center justify-center gap-1 self-end rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px]"
          >
            {savedNotice ? <Check className="h-3.5 w-3.5" /> : null}
            <span>{savedNotice ? 'Saved' : 'Save'}</span>
          </button>
        </form>
      </div>

      {/* Key Streak & Habit Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 tabular-nums">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Flame className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Current Streak</span>
          </div>
          <div className="mt-1 text-2xl font-bold text-[var(--accent)] sm:text-3xl">
            {stats.currentStreak} {stats.currentStreak === 1 ? 'day' : 'days'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            Longest: {stats.longestStreak} days
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs text-[var(--text-muted)]">Today&apos;s Goal</div>
          <div className="mt-1 text-2xl font-bold text-[var(--text-strong)] sm:text-3xl">
            {stats.todaySessions} / {profile.dailyGoalSessions}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">sessions completed today</div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Award className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Peak Speed</span>
          </div>
          <div className="mt-1 text-2xl font-bold text-[var(--text-strong)] sm:text-3xl">
            {stats.peakWpm} <span className="text-xs font-medium text-[var(--text-muted)] sm:text-sm">WPM</span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">all-time personal best</div>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs text-[var(--text-muted)]">Total Practice</div>
          <div className="mt-1 text-2xl font-bold text-[var(--text-strong)] sm:text-3xl">
            {stats.totalSessions}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            sessions · {stats.totalMinutes} min logged
          </div>
        </div>
      </div>

      {/* GitHub-Style 16-Week Daily Practice Heatmap */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
            <Calendar className="h-4 w-4 text-[var(--accent)]" />
            <span>16-Week Practice Consistency</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span>Less</span>
            <span className="h-3 w-3 rounded-[3px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
            <span className="h-3 w-3 rounded-[3px] bg-[var(--accent)]/30" />
            <span className="h-3 w-3 rounded-[3px] bg-[var(--accent)]/60" />
            <span className="h-3 w-3 rounded-[3px] bg-[var(--accent)]" />
            <span>More</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-1.5">
            {heatmapWeeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1.5">
                {week.map((day) => {
                  const intensityClass =
                    day.count === 0
                      ? 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)]'
                      : day.count === 1
                        ? 'bg-[var(--accent)]/30'
                        : day.count <= 3
                          ? 'bg-[var(--accent)]/65'
                          : 'bg-[var(--accent)]';

                  return (
                    <div
                      key={day.date}
                      title={`${day.date}: ${day.count} ${day.count === 1 ? 'session' : 'sessions'}${day.wpm ? ` · Best ${day.wpm} WPM` : ''}`}
                      className={`h-4 w-4 rounded-[3px] ${intensityClass}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 30-Session WPM Trend Chart */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
            <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
            <span>Recent 30-Session Speed Trend</span>
          </div>
          <span className="text-xs text-[var(--text-muted)] tabular-nums">
            {trendSessions.length} recorded runs
          </span>
        </div>

        {!trendSvg ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            Complete at least 2 typing tests to plot your speed trend curve.
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${trendSvg.width} ${trendSvg.height}`}
            className="h-[180px] w-full overflow-visible"
            role="img"
            aria-label="Recent WPM speed trend"
          >
            {[0, 0.5, 1].map((t) => {
              const y = trendSvg.padT + trendSvg.plotH - t * trendSvg.plotH;
              return (
                <g key={t}>
                  <line
                    x1={trendSvg.padL}
                    y1={y}
                    x2={trendSvg.width - trendSvg.padR}
                    y2={y}
                    stroke="var(--border-hairline)"
                    strokeWidth="1"
                  />
                  <text
                    x={trendSvg.padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="var(--text-muted)"
                    fontSize="11"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {Math.round(trendSvg.maxWpm * t)}
                  </text>
                </g>
              );
            })}
            <path
              d={trendSvg.d}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {trendSvg.wpmPts.map((pt, idx) => (
              <circle
                key={idx}
                cx={pt.x}
                cy={pt.y}
                r="3.5"
                fill="var(--accent)"
                stroke="var(--bg-surface)"
                strokeWidth="1.5"
              >
                <title>
                  Run #{idx + 1}: {pt.wpm} WPM ({pt.acc}% accuracy)
                </title>
              </circle>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
};
