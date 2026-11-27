import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Brain,
  Code2,
  Flame,
  Home,
  LogIn,
  PanelLeftOpen,
  Plus,
  Swords,
  User,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { CustomInputPanel } from './components/CustomInputPanel';
import { DsaSectionView } from './components/DsaSectionView';
import { HomeView } from './components/HomeView';
import { LiveRaceView } from './components/LiveRaceView';
import { PlansModal } from './components/PlansModal';
import { ProfileView } from './components/ProfileView';
import { ResultsDashboard } from './components/ResultsDashboard';
import { ReviewQueueView } from './components/ReviewQueueView';
import { NavDestination, Sidebar } from './components/Sidebar';
import { TypingArena } from './components/TypingArena';
import { DSA_CURRICULUM } from './data/dsaCurriculum';
import {
  buildApiHeaders,
  fetchAuthMe,
  rotateClientId,
  TypingProgressDraft,
} from './engine/apiClient';
import { generateWeakKeyDrill } from './engine/weakKeyDrill';
import {
  clearWorkspaceCache,
  getWorkspaceScope,
  SnippetPayload,
  useTypingHistory,
} from './hooks/useTypingHistory';
import {
  AuthUser,
  CharErrorBreakdown,
  CodeLanguage,
  DsaProblem,
  HistoryItem,
  InputMode,
  QAItem,
  RecallLevel,
  TypingResult,
} from './types/typing';

interface InputDraft {
  editingItemId: string | null;
  mode: InputMode;
  language?: CodeLanguage;
  title: string;
  content: string;
  question?: string;
  expectedOutput?: string;
  qaItems?: QAItem[];
}

interface NavSnapshot {
  view: NavDestination;
  activeItemId: string | null;
  activeResult: TypingResult | null;
}

const VIEW_LABELS: Record<NavDestination, string> = {
  home: 'Home',
  typing: 'Typing Arena',
  input: 'Add Input',
  results: 'Results',
  review: 'SRS Queue',
  packs: 'DSA Packs',
  race: 'Live Race',
  profile: 'Streaks',
};

export default function App() {
  // Server-verified account session (bearer token strictly in React memory — never localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const handleBootstrapUser = useCallback((user: AuthUser | null) => {
    setAuthUser((prev) => {
      if (user && prev?.id === user.id && prev.email === user.email && prev.displayName === user.displayName) {
        return prev;
      }
      return user;
    });
  }, []);

  const {
    history,
    settings,
    profile,
    completedDsaIds,
    customDsaProblems,
    customDsaCategories,
    resumeState,
    hydrationVersion,
    addOrSelectSnippet,
    updateItemContent,
    recordResult,
    touchItem,
    deleteItem,
    clearHistory,
    updateSetting,
    updateProfile,
    updateResumeState,
    markDsaCompleted,
    addCustomDsaProblem,
    deleteCustomDsaProblem,
    addCustomDsaCategory,
    deleteCustomDsaCategory,
  } = useTypingHistory(authToken, authUser?.id ?? null, handleBootstrapUser);

  const hasDeepLinkRef = useRef(
    typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).has('race') ||
        new URLSearchParams(window.location.search).has('deck') ||
        window.location.hash.startsWith('#deck='))
  );
  const lastRestoredHydrationRef = useRef(0);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [activeItemId, setActiveItemId] = useState<string | null>(() => history[0]?.id ?? null);
  // Default view is the TypeBench Home Page
  const [view, setView] = useState<NavDestination>('home');
  const [sessionKey, setSessionKey] = useState(1);
  const [activeResult, setActiveResult] = useState<TypingResult | null>(null);
  const [navStack, setNavStack] = useState<NavSnapshot[]>([]);
  const [plansOpen, setPlansOpen] = useState(false);
  const [pendingRaceCode, setPendingRaceCode] = useState<string | null>(null);
  const [sharedDeckBanner, setSharedDeckBanner] = useState<string | null>(null);

  const [inputDraft, setInputDraft] = useState<InputDraft>({
    editingItemId: null,
    mode: 'code',
    language: 'JavaScript',
    title: '',
    content: '',
  });
  const [inputComposerKey, setInputComposerKey] = useState(1);

  const allDsaProblems = useMemo<DsaProblem[]>(
    () => [...DSA_CURRICULUM, ...customDsaProblems],
    [customDsaProblems]
  );

  const activeItem = useMemo<HistoryItem | null>(
    () => history.find((item) => item.id === activeItemId) ?? null,
    [history, activeItemId]
  );

  const dueReviewCount = useMemo(() => {
    const now = Date.now();
    return history.filter(
      (item) => item.srsNextReviewAt !== undefined && item.srsNextReviewAt <= now
    ).length;
  }, [history]);

  // Unified navigation helper pushing current page onto navStack so Back works on every page
  const navigateTo = useCallback(
    (
      nextView: NavDestination,
      opts?: {
        itemId?: string | null;
        result?: TypingResult | null;
        resetSession?: boolean;
        replace?: boolean;
      }
    ) => {
      const nextItemId = opts && 'itemId' in opts ? (opts.itemId ?? null) : activeItemId;
      const nextResult = opts && 'result' in opts ? (opts.result ?? null) : activeResult;

      const isSamePage =
        view === nextView &&
        activeItemId === nextItemId &&
        (nextView !== 'results' || activeResult?.id === nextResult?.id);

      if (!opts?.replace && !isSamePage) {
        const snapshot: NavSnapshot = { view, activeItemId, activeResult };
        setNavStack((prev) => {
          const top = prev[prev.length - 1];
          if (
            top &&
            top.view === snapshot.view &&
            top.activeItemId === snapshot.activeItemId &&
            top.activeResult?.id === snapshot.activeResult?.id
          ) {
            return prev;
          }
          return [...prev.slice(-49), snapshot];
        });
      }

      if (opts && 'itemId' in opts) setActiveItemId(opts.itemId ?? null);
      if (opts && 'result' in opts) setActiveResult(opts.result ?? null);
      if (opts?.resetSession) setSessionKey((k) => k + 1);
      setView(nextView);

      updateResumeState({
        view: nextView,
        activeItemId: nextItemId,
        activeResultId: nextView === 'results' ? (nextResult?.id ?? null) : null,
        ...(opts?.resetSession ? { typingDraft: null } : {}),
      });
    },
    [activeItemId, activeResult, updateResumeState, view]
  );

  const canGoBack = navStack.length > 0 || view !== 'home';
  const previousPageLabel =
    navStack.length > 0
      ? VIEW_LABELS[navStack[navStack.length - 1].view]
      : view !== 'home'
        ? VIEW_LABELS.home
        : null;

  const handleGoBack = useCallback(() => {
    if (navStack.length > 0) {
      const prevEntry = navStack[navStack.length - 1];
      setNavStack((prev) => prev.slice(0, -1));
      setActiveItemId(prevEntry.activeItemId);
      setActiveResult(prevEntry.activeResult);
      setView(prevEntry.view);
      updateResumeState({
        view: prevEntry.view,
        activeItemId: prevEntry.activeItemId,
        activeResultId: prevEntry.view === 'results' ? (prevEntry.activeResult?.id ?? null) : null,
      });
      return;
    }
    if (view !== 'home') {
      setActiveResult(null);
      setView('home');
      updateResumeState({ view: 'home', activeResultId: null });
    }
  }, [navStack, updateResumeState, view]);

  const handleGoHome = useCallback(() => {
    navigateTo('home');
  }, [navigateTo]);

  // Determine the next synchronous DSA problem in the same algorithm category
  const nextDsaProblem = useMemo<DsaProblem | null>(() => {
    if (!activeItem?.dsaProblemId || !activeItem.dsaCategory) return null;
    const track = allDsaProblems
      .filter((p) => p.category === activeItem.dsaCategory)
      .sort((a, b) => a.order - b.order);
    const idx = track.findIndex((p) => p.id === activeItem.dsaProblemId);
    if (idx < 0 || idx + 1 >= track.length) return null;
    return track[idx + 1];
  }, [activeItem, allDsaProblems]);

  // Sync completed DSA progress to server account if authenticated
  const syncDsaProgressToAccount = useCallback(
    (newIds: string[]) => {
      if ((!authToken && !authUser) || newIds.length === 0) return;
      fetch('/api/auth/dsa-progress', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildApiHeaders(authToken),
        body: JSON.stringify({ completedDsaIds: newIds }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { user?: AuthUser } | null) => {
          if (data?.user) {
            setAuthUser(data.user);
          }
        })
        .catch(() => {});
    },
    [authToken, authUser]
  );

  // Restore authenticated user session from HttpOnly cookie on initial load
  useEffect(() => {
    let cancelled = false;
    void fetchAuthMe().then((user) => {
      if (!cancelled && user) {
        setAuthUser(user);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Restore user's last view, active snippet/DSA step, and results after DB hydration
  useEffect(() => {
    if (hydrationVersion === 0 || hydrationVersion === lastRestoredHydrationRef.current) return;
    lastRestoredHydrationRef.current = hydrationVersion;
    if (hasDeepLinkRef.current) return;

    const matchedItem =
      (resumeState.activeItemId
        ? history.find((h) => h.id === resumeState.activeItemId)
        : null) ??
      history[0] ??
      null;

    setActiveItemId(matchedItem?.id ?? null);

    let targetView = resumeState.view || 'home';
    let restoredResult: TypingResult | null = null;
    if (targetView === 'results' && matchedItem) {
      restoredResult =
        (resumeState.activeResultId
          ? matchedItem.recentResults.find((r) => r.id === resumeState.activeResultId)
          : null) ??
        matchedItem.lastResult ??
        null;
      if (!restoredResult) {
        targetView = 'typing';
      }
    } else if ((targetView === 'typing' || targetView === 'results') && !matchedItem) {
      targetView = 'home';
    }

    setActiveResult(restoredResult);
    setView(targetView);
    setSessionKey((k) => k + 1);
  }, [hydrationVersion, history, resumeState]);

  const handleAuthenticated = useCallback((token: string, user: AuthUser) => {
    // Rotate guest client ID so this browser's guest namespace is decoupled from the signed-in account
    clearWorkspaceCache(getWorkspaceScope(null));
    rotateClientId();
    setNavStack([]);
    setActiveResult(null);
    setActiveItemId(null);
    setAuthToken(token);
    setAuthUser(user);
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildApiHeaders(authToken),
      });
    } catch {
      // Proceed with local sign-out even if network request fails
    }
    if (authUser?.id) {
      clearWorkspaceCache(getWorkspaceScope(authUser.id));
    }
    clearWorkspaceCache(getWorkspaceScope(null));
    rotateClientId();
    setNavStack([]);
    setActiveResult(null);
    setActiveItemId(null);
    setView('home');
    setAuthToken(null);
    setAuthUser(null);
  }, [authToken, authUser]);

  // Handle incoming ?deck=ID, #deck=..., or ?race=CODE links on initial mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raceCode = params.get('race');
    const deckId = params.get('deck');
    const hash = window.location.hash;

    if (raceCode) {
      setPendingRaceCode(raceCode.trim().toUpperCase());
      setView('race');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (deckId) {
      fetch(`/api/decks/${encodeURIComponent(deckId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { deck?: SnippetPayload } | null) => {
          if (data?.deck && data.deck.content) {
            const added = addOrSelectSnippet({
              ...data.deck,
              sourceTag: 'Shared Deck',
            });
            setActiveItemId(added.id);
            setActiveResult(null);
            setSessionKey((k) => k + 1);
            setView('typing');
            setSharedDeckBanner(`Loaded shared study deck: ${added.title}`);
            window.setTimeout(() => setSharedDeckBanner(null), 4000);
          }
        })
        .catch(() => {})
        .finally(() => {
          window.history.replaceState({}, '', window.location.pathname);
        });
      return;
    }

    if (hash.startsWith('#deck=')) {
      try {
        const raw = hash.slice('#deck='.length);
        const decoded = JSON.parse(decodeURIComponent(escape(atob(raw)))) as SnippetPayload;
        if (decoded && decoded.content && decoded.mode) {
          const added = addOrSelectSnippet({ ...decoded, sourceTag: 'Shared Deck' });
          setActiveItemId(added.id);
          setActiveResult(null);
          setSessionKey((k) => k + 1);
          setView('typing');
          setSharedDeckBanner(`Loaded shared study deck: ${added.title}`);
          window.setTimeout(() => setSharedDeckBanner(null), 4000);
        }
      } catch {
        // Ignore invalid hash
      }
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [addOrSelectSnippet]);

  useEffect(() => {
    if (activeItemId && !activeItem) {
      if (history.length > 0) {
        setActiveItemId(history[0].id);
        setSessionKey((k) => k + 1);
        if (view === 'typing' || view === 'results') setView('typing');
      } else {
        setActiveItemId(null);
        if (view === 'typing' || view === 'results') setView('input');
      }
    }
  }, [activeItemId, activeItem, history, view]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setInputDraft({
          editingItemId: null,
          mode: activeItem?.mode ?? 'code',
          language: activeItem?.language ?? 'JavaScript',
          title: '',
          content: '',
        });
        setInputComposerKey((k) => k + 1);
        navigateTo('input');
      } else if (e.altKey && e.key === 'ArrowLeft' && canGoBack) {
        e.preventDefault();
        handleGoBack();
      } else if (e.key === 'Escape' && view === 'results' && activeItem) {
        e.preventDefault();
        navigateTo('typing', { result: null, resetSession: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeItem, canGoBack, handleGoBack, navigateTo, view]);

  const handleOpenAddNew = useCallback(() => {
    setInputDraft({
      editingItemId: null,
      mode: activeItem?.mode ?? 'code',
      language: activeItem?.language ?? 'JavaScript',
      title: '',
      content: '',
    });
    setInputComposerKey((k) => k + 1);
    navigateTo('input');
  }, [activeItem, navigateTo]);

  const handleStartPrimaryPractice = useCallback(() => {
    const target = activeItem ?? history[0] ?? null;
    if (target) {
      navigateTo('typing', { itemId: target.id, result: null, resetSession: true });
    } else {
      handleOpenAddNew();
    }
  }, [activeItem, handleOpenAddNew, history, navigateTo]);

  const handleResetInput = useCallback(() => {
    setInputDraft({
      editingItemId: null,
      mode: activeItem?.mode ?? 'code',
      language: activeItem?.language ?? 'JavaScript',
      title: '',
      content: '',
    });
    setInputComposerKey((k) => k + 1);
    navigateTo('input');
  }, [activeItem, navigateTo]);

  const handleEditCurrentInput = useCallback(() => {
    if (!activeItem) {
      handleOpenAddNew();
      return;
    }
    setInputDraft({
      editingItemId: activeItem.id,
      mode: activeItem.mode,
      language: activeItem.language ?? 'JavaScript',
      title: activeItem.title,
      content: activeItem.content,
      question: activeItem.question,
      expectedOutput: activeItem.expectedOutput,
      qaItems: activeItem.qaItems,
    });
    setInputComposerKey((k) => k + 1);
    navigateTo('input');
  }, [activeItem, handleOpenAddNew, navigateTo]);

  const handleStartFromComposer = useCallback(
    (payload: SnippetPayload) => {
      let targetId: string;
      if (inputDraft.editingItemId) {
        updateItemContent(inputDraft.editingItemId, payload);
        targetId = inputDraft.editingItemId;
      } else {
        const created = addOrSelectSnippet(payload);
        targetId = created.id;
      }
      navigateTo('typing', { itemId: targetId, result: null, resetSession: true });
    },
    [addOrSelectSnippet, inputDraft.editingItemId, navigateTo, updateItemContent]
  );

  const handleSelectHistoryItem = useCallback(
    (item: HistoryItem, recallLevel?: RecallLevel) => {
      if (recallLevel) {
        updateSetting('recallLevel', recallLevel);
      }
      touchItem(item.id);
      navigateTo('typing', { itemId: item.id, result: null, resetSession: true });
    },
    [navigateTo, touchItem, updateSetting]
  );

  const handleStartDsaProblem = useCallback(
    (problem: DsaProblem, stepNumber?: number) => {
      const existing = history.find((h) => h.dsaProblemId === problem.id);
      const trackStep =
        stepNumber ??
        (allDsaProblems
          .filter((p) => p.category === problem.category)
          .sort((a, b) => a.order - b.order)
          .findIndex((p) => p.id === problem.id) +
          1);
      updateResumeState({
        activeDsaCategory: problem.category,
        activeDsaProblemId: problem.id,
        activeDsaStep: trackStep > 0 ? trackStep : 1,
      });

      if (existing) {
        handleSelectHistoryItem(existing, 'full');
        return;
      }
      const created = addOrSelectSnippet({
        title: problem.title,
        content: problem.code,
        mode: 'code',
        language: problem.language,
        question: `${problem.question} [Time: ${problem.timeComplexity} · Space: ${problem.spaceComplexity}]`,
        expectedOutput: problem.expectedOutput,
        sourceTag: problem.sourceRepoName,
        dsaProblemId: problem.id,
        dsaCategory: problem.category,
      });
      updateSetting('recallLevel', 'full');
      navigateTo('typing', { itemId: created.id, result: null, resetSession: true });
    },
    [
      addOrSelectSnippet,
      allDsaProblems,
      handleSelectHistoryItem,
      history,
      navigateTo,
      updateResumeState,
      updateSetting,
    ]
  );

  const handleStartWeakKeyDrill = useCallback(
    (weakKeys: CharErrorBreakdown[], sourceMode: InputMode) => {
      const drill = generateWeakKeyDrill(weakKeys, sourceMode);
      const created = addOrSelectSnippet({
        title: drill.title,
        content: drill.content,
        mode: drill.mode,
        language: drill.mode === 'code' ? 'TypeScript' : undefined,
        sourceTag: 'Weak Key Drill',
      });
      updateSetting('recallLevel', 'full');
      navigateTo('typing', { itemId: created.id, result: null, resetSession: true });
    },
    [addOrSelectSnippet, navigateTo, updateSetting]
  );

  const handleAdvanceRecall = useCallback(
    (nextLevel: RecallLevel) => {
      updateSetting('recallLevel', nextLevel);
      navigateTo('typing', { result: null, resetSession: true });
    },
    [navigateTo, updateSetting]
  );

  const handleInspectHistoryResult = useCallback(
    (item: HistoryItem) => {
      if (!item.lastResult) return;
      navigateTo('results', { itemId: item.id, result: item.lastResult });
    },
    [navigateTo]
  );

  const handleResetCurrentTest = useCallback(() => {
    if (!activeItem) return;
    navigateTo('typing', { result: null, resetSession: true });
  }, [activeItem, navigateTo]);

  const checkAndUnlockDsa = useCallback(
    (result: TypingResult) => {
      if (
        activeItem?.dsaProblemId &&
        result.charStats.incorrect === 0 &&
        result.charStats.missed === 0
      ) {
        markDsaCompleted(activeItem.dsaProblemId);
        syncDsaProgressToAccount([activeItem.dsaProblemId]);
      }
    },
    [activeItem?.dsaProblemId, markDsaCompleted, syncDsaProgressToAccount]
  );

  const handleRecordResultOnly = useCallback(
    (result: TypingResult) => {
      const unlockedDsaId =
        activeItem?.dsaProblemId &&
        result.charStats.incorrect === 0 &&
        result.charStats.missed === 0
          ? activeItem.dsaProblemId
          : undefined;
      if (activeItemId) {
        recordResult(activeItemId, result, unlockedDsaId);
      }
      checkAndUnlockDsa(result);
      setActiveResult(result);
    },
    [activeItem?.dsaProblemId, activeItemId, checkAndUnlockDsa, recordResult]
  );

  const handleCompleteTest = useCallback(
    (result: TypingResult) => {
      const unlockedDsaId =
        activeItem?.dsaProblemId &&
        result.charStats.incorrect === 0 &&
        result.charStats.missed === 0
          ? activeItem.dsaProblemId
          : undefined;
      if (activeItemId && activeResult?.id !== result.id) {
        recordResult(activeItemId, result, unlockedDsaId);
      }
      checkAndUnlockDsa(result);
      navigateTo('results', { result });
    },
    [activeItem?.dsaProblemId, activeItemId, activeResult?.id, checkAndUnlockDsa, navigateTo, recordResult]
  );

  const handleClearHistory = useCallback(() => {
    clearHistory();
    setNavStack([]);
    setActiveItemId(null);
    setActiveResult(null);
    setView('home');
    setInputDraft({
      editingItemId: null,
      mode: 'code',
      language: 'JavaScript',
      title: '',
      content: '',
    });
    setInputComposerKey((k) => k + 1);
  }, [clearHistory]);

  return (
    <div className="font-ui flex h-[100dvh] w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        history={history}
        activeItemId={activeItemId}
        activeView={view}
        activeTheme={settings.theme}
        isOpen={sidebarOpen}
        onGoHome={handleGoHome}
        onCloseMobile={() => {
          if (window.innerWidth < 768) setSidebarOpen(false);
        }}
        onToggleCollapse={() => setSidebarOpen(false)}
        onAddNew={handleOpenAddNew}
        onResetCurrentTest={handleResetCurrentTest}
        onResetInput={handleResetInput}
        onOpenPlans={() => setPlansOpen(true)}
        onChangeTheme={(theme) => updateSetting('theme', theme)}
        onSelectHistoryItem={(item) => handleSelectHistoryItem(item)}
        onInspectHistoryResult={handleInspectHistoryResult}
        onDeleteItem={deleteItem}
        onClearHistory={handleClearHistory}
      />

      {/* Right Workspace Column — Smoothly shifts with Sidebar on tablet/desktop */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden transition-all duration-200 ease-out">
        {/* Top Navigation Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 sm:px-4 md:gap-3 lg:px-6">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open sidebar"
                title="Show history sidebar"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] sm:h-9 sm:w-9"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}

            {/* Back button on every page */}
            <button
              type="button"
              onClick={handleGoBack}
              disabled={!canGoBack}
              title={
                previousPageLabel
                  ? `Back to ${previousPageLabel} (Alt+Left)`
                  : 'Already on Home Page'
              }
              aria-label={previousPageLabel ? `Go back to ${previousPageLabel}` : 'Go back'}
              className="flex h-10 min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap sm:h-9 sm:px-3"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back</span>
            </button>

            {/* Brand link to Home Page (always shown below md, and on md+ when sidebar is closed) */}
            <button
              type="button"
              onClick={handleGoHome}
              title="TypeBench Home"
              className={`mr-1 flex h-10 shrink-0 items-center rounded-md px-1.5 text-sm font-bold text-[var(--text-strong)] whitespace-nowrap transition-colors hover:bg-[var(--bg-surface)] sm:h-9 sm:text-[15px] ${
                sidebarOpen ? 'md:hidden' : 'inline-flex'
              }`}
            >
              Type<span className="text-[var(--accent)]">Bench</span>
            </button>

            {/* Primary Top Nav Tabs (md+ Desktop/Tablet; phones & narrow tablets use bottom bar) */}
            <nav
              aria-label="Primary Workspace Navigation"
              className="hidden items-center gap-0.5 overflow-x-auto no-scrollbar md:flex lg:gap-1"
            >
              <button
                type="button"
                onClick={() => navigateTo('review')}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap lg:px-3 ${
                  view === 'review'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-strong)]'
                }`}
              >
                <Brain className="h-3.5 w-3.5 shrink-0" />
                <span>SRS Queue</span>
                {dueReviewCount > 0 && (
                  <span className="tabular-nums text-[11px] font-semibold text-[var(--accent)]">
                    {dueReviewCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigateTo('packs')}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap lg:px-3 ${
                  view === 'packs'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-strong)]'
                }`}
              >
                <Code2 className="h-3.5 w-3.5 shrink-0" />
                <span>DSA Packs</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('race')}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap lg:px-3 ${
                  view === 'race'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-strong)]'
                }`}
              >
                <Swords className="h-3.5 w-3.5 shrink-0" />
                <span>Live Race</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('profile')}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap lg:px-3 ${
                  view === 'profile'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)]/60 hover:text-[var(--text-strong)]'
                }`}
              >
                <Flame className="h-3.5 w-3.5 shrink-0" />
                <span>Streaks</span>
              </button>
            </nav>

            {sharedDeckBanner && (
              <span className="hidden truncate text-xs font-medium text-[var(--accent)] 2xl:inline">
                · {sharedDeckBanner}
              </span>
            )}
          </div>

          {/* Right Header Controls: Add Input + Account */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {view !== 'input' && view !== 'packs' && (
              <button
                type="button"
                onClick={handleOpenAddNew}
                aria-label="Add custom code, Q&A, or text"
                title="Add Input (Ctrl/Cmd+K)"
                className="flex h-10 min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:h-9 sm:px-3"
              >
                <Plus className="h-4 w-4 text-[var(--accent)] sm:h-3.5 sm:w-3.5" />
                <span className="hidden xl:inline">Add Input</span>
                <span className="hidden text-[11px] text-[var(--text-muted)] 2xl:inline">⌘K</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              className={`flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:h-9 sm:px-3 ${
                authUser
                  ? 'border-[var(--accent)]/60 bg-[var(--bg-surface)] text-[var(--text-strong)] hover:border-[var(--accent)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]'
              }`}
              title={
                authUser
                  ? `Signed in as ${authUser.email} — click for account or sign out`
                  : 'Sign in or create account'
              }
            >
              {authUser ? (
                <>
                  <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="max-w-[72px] truncate sm:max-w-[110px]">
                    {authUser.displayName}
                  </span>
                </>
              ) : (
                <>
                  <LogIn className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>Account</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          {view === 'home' ? (
            <HomeView
              history={history}
              profile={profile}
              totalDsaCount={allDsaProblems.length}
              completedDsaCount={completedDsaIds.length}
              dueReviewCount={dueReviewCount}
              onNavigate={(dest) => navigateTo(dest)}
              onStartPrimaryPractice={handleStartPrimaryPractice}
              onSelectHistoryItem={(item) => handleSelectHistoryItem(item)}
            />
          ) : view === 'review' ? (
            <ReviewQueueView history={history} onPracticeItem={handleSelectHistoryItem} />
          ) : view === 'packs' ? (
            <DsaSectionView
              problems={allDsaProblems}
              customCategories={customDsaCategories}
              completedDsaIds={completedDsaIds}
              initialCategory={resumeState.activeDsaCategory ?? null}
              initialPage={resumeState.activeDsaPage ?? 1}
              onBrowseStateChange={(category, page) =>
                updateResumeState({ activeDsaCategory: category, activeDsaPage: page })
              }
              onStartDsaProblem={handleStartDsaProblem}
              onAddCustomProblem={addCustomDsaProblem}
              onDeleteCustomProblem={deleteCustomDsaProblem}
              onAddCustomCategory={addCustomDsaCategory}
              onDeleteCustomCategory={deleteCustomDsaCategory}
            />
          ) : view === 'race' ? (
            <LiveRaceView
              history={history}
              settings={settings}
              defaultPlayerName={authUser?.displayName || profile.displayName}
              initialRoomCode={pendingRaceCode}
              onClearInitialRoomCode={() => setPendingRaceCode(null)}
            />
          ) : view === 'profile' ? (
            <ProfileView profile={profile} onUpdateProfile={updateProfile} />
          ) : view === 'input' || !activeItem ? (
            <CustomInputPanel
              key={inputComposerKey}
              initialMode={inputDraft.mode}
              initialLanguage={inputDraft.language}
              initialTitle={inputDraft.title}
              initialContent={inputDraft.content}
              initialQuestion={inputDraft.question}
              initialExpectedOutput={inputDraft.expectedOutput}
              initialQaItems={inputDraft.qaItems}
              canCancel={canGoBack}
              onCancel={handleGoBack}
              onStart={handleStartFromComposer}
            />
          ) : view === 'results' && activeResult ? (
            <ResultsDashboard
              item={activeItem}
              result={activeResult}
              nextDsaProblemTitle={nextDsaProblem?.title ?? null}
              onStartNextDsaProblem={
                nextDsaProblem ? () => handleStartDsaProblem(nextDsaProblem) : undefined
              }
              onRepeat={handleResetCurrentTest}
              onAddNew={handleOpenAddNew}
              onStartWeakKeyDrill={handleStartWeakKeyDrill}
              onAdvanceRecall={handleAdvanceRecall}
            />
          ) : (
            <TypingArena
              item={activeItem}
              sessionKey={sessionKey}
              settings={settings}
              initialDraft={resumeState.typingDraft ?? null}
              onDraftChange={(draft: TypingProgressDraft | null) =>
                updateResumeState({ typingDraft: draft })
              }
              nextDsaProblemTitle={nextDsaProblem?.title ?? null}
              onStartNextDsaProblem={
                nextDsaProblem ? () => handleStartDsaProblem(nextDsaProblem) : undefined
              }
              onUpdateSetting={updateSetting}
              onComplete={handleCompleteTest}
              onRecordResultOnly={handleRecordResultOnly}
              onRestart={() => setSessionKey((k) => k + 1)}
              onEditInput={handleEditCurrentInput}
            />
          )}
        </main>

        {/* Mobile & Compact Tablet Bottom Navigation Bar (< 768px — 56px thumb-zone nav) */}
        <nav
          aria-label="Mobile Navigation"
          className="grid h-14 shrink-0 grid-cols-5 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)] md:hidden"
        >
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              view === 'home' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('packs')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              view === 'packs' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Code2 className="h-4 w-4" />
            <span>DSA</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('race')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              view === 'race' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Swords className="h-4 w-4" />
            <span>Race</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('review')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              view === 'review' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Brain className="h-4 w-4" />
            <span>SRS</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('profile')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
              view === 'profile' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Flame className="h-4 w-4" />
            <span>Streaks</span>
          </button>
        </nav>
      </div>

      {plansOpen && <PlansModal currentPlan={profile.plan} onClose={() => setPlansOpen(false)} />}

      {accountModalOpen && (
        <AccountModal
          user={authUser}
          completedDsaIds={completedDsaIds}
          onClose={() => setAccountModalOpen(false)}
          onAuthenticated={handleAuthenticated}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
}
