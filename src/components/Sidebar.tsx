import React, { useMemo, useState } from 'react';
import {
  AlignLeft,
  BarChart2,
  BookOpen,
  Code2,
  Crown,
  FileX2,
  PanelLeftClose,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { getTimeGroup, TimeGroup } from '../engine/typingMetrics';
import { HistoryItem, InputMode, ThemeId } from '../types/typing';

export type NavDestination = 'home' | 'typing' | 'input' | 'results' | 'review' | 'packs' | 'race' | 'profile';

interface SidebarProps {
  history: HistoryItem[];
  activeItemId: string | null;
  activeView: NavDestination;
  activeTheme: ThemeId;
  isOpen: boolean;
  onGoHome: () => void;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  onAddNew: () => void;
  onResetCurrentTest: () => void;
  onResetInput: () => void;
  onOpenPlans: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onSelectHistoryItem: (item: HistoryItem) => void;
  onInspectHistoryResult: (item: HistoryItem) => void;
  onDeleteItem: (id: string) => void;
  onClearHistory: () => void;
}

const TIME_GROUP_ORDER: TimeGroup[] = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'];

const THEMES: { id: ThemeId; label: string; bg: string; accent: string }[] = [
  { id: 'serika', label: 'Serika', bg: '#323437', accent: '#E2B714' },
  { id: 'nord', label: 'Nord', bg: '#2E3440', accent: '#88C0D0' },
  { id: 'tokyo', label: 'Tokyo', bg: '#1A1B26', accent: '#7AA2F7' },
  { id: 'paper', label: 'Paper', bg: '#F5F4EF', accent: '#C27803' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  history,
  activeItemId,
  activeView,
  activeTheme,
  isOpen,
  onGoHome,
  onCloseMobile,
  onToggleCollapse,
  onAddNew,
  onResetCurrentTest,
  onResetInput,
  onOpenPlans,
  onChangeTheme,
  onSelectHistoryItem,
  onInspectHistoryResult,
  onDeleteItem,
  onClearHistory,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | InputMode>('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        (item.question?.toLowerCase().includes(q) ?? false) ||
        (item.language?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [history, searchQuery, modeFilter]);

  const groupedHistory = useMemo(() => {
    const groups: Record<TimeGroup, HistoryItem[]> = {
      Today: [],
      Yesterday: [],
      'Previous 7 Days': [],
      Older: [],
    };

    for (const item of filteredHistory) {
      const group = getTimeGroup(item.lastPracticedAt);
      groups[group].push(item);
    }
    return groups;
  }, [filteredHistory]);

  const overallBestWpm = useMemo(() => {
    let best = 0;
    for (const item of history) {
      if (item.bestWpm !== null && item.bestWpm > best) {
        best = item.bestWpm;
      }
    }
    return best > 0 ? Math.round(best) : null;
  }, [history]);

  return (
    <>
      {/* Mobile/Compact Tablet backdrop (< 768px); on md+ sidebar smoothly pushes top nav & content */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/55 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Typing History Navigation"
        aria-hidden={!isOpen}
        className={`flex h-full shrink-0 flex-col overflow-hidden border-r bg-[var(--bg-sidebar)] text-[var(--text-primary)] transition-[width,transform,border-color,opacity] duration-200 ease-out max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-[280px] max-md:max-w-[85vw] md:relative md:z-30 ${
          isOpen
            ? 'max-md:translate-x-0 md:w-[256px] xl:w-[272px] border-[var(--border-hairline)] opacity-100'
            : 'max-md:-translate-x-full md:w-0 border-transparent opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex h-full w-[280px] max-md:w-full md:w-[256px] xl:w-[272px] shrink-0 flex-col">
          {/* Top brand (clicks to Home Page) & collapse */}
          <div className="flex items-center justify-between px-4 pt-4 pb-3">
            <button
              type="button"
              onClick={() => {
                onGoHome();
                onCloseMobile();
              }}
              title="Go to TypeBench Home"
              className="flex items-center gap-2 min-w-0 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-surface)]"
            >
              <span className="text-base font-bold tracking-tight text-[var(--text-strong)] whitespace-nowrap">
                Type<span className="text-[var(--accent)]">Bench</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Hide sidebar"
              aria-label="Hide sidebar"
              className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

        {/* Primary Add Input Button + Reset Controls */}
        <div className="space-y-2 px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              onAddNew();
              onCloseMobile();
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] active:scale-[0.99] whitespace-nowrap sm:min-h-[40px]"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>Add Code / Q&amp;A / Text</span>
          </button>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onResetCurrentTest();
                onCloseMobile();
              }}
              disabled={!activeItemId}
              title="Restart the active typing test from the beginning"
              className="flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>Reset Test</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onResetInput();
                onCloseMobile();
              }}
              title="Clear and enter fresh custom code, Q&A, or text"
              className="flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap"
            >
              <FileX2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span>Reset Input</span>
            </button>
          </div>
        </div>

        {/* Search & Mode Filter */}
        <div className="space-y-2 border-y border-[var(--border-subtle)] px-3 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search history..."
              aria-label="Search typing history"
              className="w-full rounded-md bg-[var(--bg-surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none ring-1 ring-transparent transition-all focus:ring-[var(--accent)]/60"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-md bg-[var(--bg-input)] p-0.5">
            {(['all', 'code', 'qa', 'text'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setModeFilter(tab)}
                className={`rounded py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  modeFilter === tab
                    ? 'bg-[var(--bg-surface)] text-[var(--text-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                {tab === 'all' ? 'All' : tab === 'code' ? 'Code' : tab === 'qa' ? 'Q&A' : 'Text'}
              </button>
            ))}
          </div>
        </div>

        {/* Time-Grouped History List */}
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {filteredHistory.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {history.length === 0 ? 'No typing history yet' : 'No matching history'}
              </p>
              <p className="mt-1 text-xs text-[var(--text-subtle)]">
                {history.length === 0
                  ? 'Click Add Code / Q&A / Text above to paste your own content and start.'
                  : 'Try another search term or filter.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {TIME_GROUP_ORDER.map((groupName) => {
                const items = groupedHistory[groupName];
                if (items.length === 0) return null;

                return (
                  <div key={groupName}>
                    <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {groupName}
                    </div>
                    <ul className="space-y-0.5">
                      {items.map((item) => {
                        const isActive =
                          item.id === activeItemId &&
                          (activeView === 'typing' || activeView === 'results');
                        const modeTag =
                          item.mode === 'code'
                            ? item.language ?? 'Code'
                            : item.mode === 'qa'
                              ? `${item.qaItems?.length ?? 1} Q&As`
                              : 'Text';

                        return (
                          <li key={item.id} className="group relative">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectHistoryItem(item);
                                onCloseMobile();
                              }}
                              title="Click to load and start typing"
                              className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 pr-14 text-left transition-colors ${
                                isActive
                                  ? 'bg-[var(--bg-canvas)] text-[var(--text-strong)]'
                                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {item.mode === 'code' ? (
                                  <Code2
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                                    }`}
                                  />
                                ) : item.mode === 'qa' ? (
                                  <BookOpen
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                                    }`}
                                  />
                                ) : (
                                  <AlignLeft
                                    className={`h-3.5 w-3.5 shrink-0 ${
                                      isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                                    }`}
                                  />
                                )}
                                <span className="truncate text-[13px] font-medium leading-tight">
                                  {item.title}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 pl-5 text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                                <span className="truncate">{modeTag}</span>
                                <span aria-hidden="true">·</span>
                                {item.bestWpm !== null ? (
                                  <>
                                    <span className="text-[var(--accent)]">
                                      {Math.round(item.bestWpm)} wpm
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{Math.round(item.bestAccuracy ?? 100)}%</span>
                                  </>
                                ) : (
                                  <span>{item.content.length} chars</span>
                                )}
                              </div>
                            </button>

                            <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
                              {item.lastResult && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectHistoryResult(item);
                                    onCloseMobile();
                                  }}
                                  title="View last test analytics"
                                  aria-label={`View last result for ${item.title}`}
                                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent)]"
                                >
                                  <BarChart2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteItem(item.id);
                                }}
                                title="Delete from history"
                                aria-label={`Delete ${item.title}`}
                                className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--error)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sidebar Footer: Theme Swatches, Plans, Stats */}
        <div className="space-y-2.5 border-t border-[var(--border-subtle)] px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5" role="group" aria-label="Color theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTheme(t.id)}
                  title={`${t.label} theme`}
                  aria-label={`${t.label} theme`}
                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-transform ${
                    activeTheme === t.id
                      ? 'scale-105 border-[var(--accent)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--border-hairline)] opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: t.bg }}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: t.accent }}
                  />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenPlans}
              className="flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] whitespace-nowrap"
            >
              <Crown className="h-3 w-3 text-[var(--accent)]" />
              <span>Free / Pro</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
            <span>
              {history.length} {history.length === 1 ? 'session' : 'sessions'}
              {overallBestWpm !== null ? ` · Peak ${overallBestWpm} wpm` : ''}
            </span>

            {history.length > 0 && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--error)] whitespace-nowrap"
              >
                Clear all
              </button>
            )}
          </div>

          {confirmClear && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
              <span className="text-[var(--text-strong)]">Clear history?</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="rounded bg-[var(--error)] px-2 py-0.5 font-medium text-white"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      </aside>
    </>
  );
};
