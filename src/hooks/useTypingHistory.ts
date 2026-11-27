import { useCallback, useEffect, useRef, useState } from 'react';
import { PRESET_SNIPPETS } from '../data/presets';
import {
  addCustomDsaCategoryApi,
  clearSnippetsApi,
  completeDsaApi,
  createCustomDsaProblemApi,
  createSnippetApi,
  deleteCustomDsaCategoryApi,
  deleteCustomDsaProblemApi,
  deleteSnippetApi,
  fetchWorkspaceBootstrap,
  recordSnippetResultApi,
  touchSnippetApi,
  updateProfileApi,
  updateSettingsApi,
  updateSnippetApi,
  updateWorkspaceStateApi,
  WorkspaceResumeState,
} from '../engine/apiClient';
import { deriveSnippetTitle } from '../engine/typingMetrics';
import { computeNextSrsSchedule } from '../engine/weakKeyDrill';
import {
  CodeLanguage,
  DsaProblem,
  HistoryItem,
  InputMode,
  QAItem,
  RecallLevel,
  SoundProfile,
  ThemeId,
  TypingResult,
  TypingSettings,
  UserProfile,
} from '../types/typing';

const HISTORY_STORAGE_KEY = 'typebench_history_v1';
const SETTINGS_STORAGE_KEY = 'typebench_settings_v1';
const PROFILE_STORAGE_KEY = 'typebench_profile_v1';

const DEFAULT_SETTINGS: TypingSettings = {
  autoIndent: true,
  stopOnError: false,
  soundEnabled: false,
  soundProfile: 'off',
  showLiveMetrics: true,
  smoothCaret: 'medium',
  caretStyle: 'default',
  theme: 'serika',
  syntaxHighlighting: true,
  recallLevel: 'full',
};

const DEFAULT_PROFILE: UserProfile = {
  displayName: 'Typist',
  dailyGoalSessions: 5,
  plan: 'free',
  dailyLogs: {},
  sessionHistory: [],
};

function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createStarterHistory(): HistoryItem[] {
  const now = Date.now();
  const starterIds = ['preset-js-two-sum', 'preset-qa-cs-exam', 'preset-text-craft'];
  const picks = starterIds
    .map((id) => PRESET_SNIPPETS.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return picks.map((preset, idx) => ({
    id: `starter_${preset.id}`,
    title: preset.title,
    content: preset.content,
    mode: preset.mode,
    language: preset.language,
    question: preset.question,
    expectedOutput: preset.expectedOutput,
    qaItems: preset.qaItems,
    createdAt: now - idx * 60_000,
    lastPracticedAt: now - idx * 60_000,
    attempts: 0,
    bestWpm: null,
    bestAccuracy: null,
    lastResult: null,
    recentResults: [],
    srsStage: 'new',
    srsIntervalDays: 0,
    srsStreak: 0,
  }));
}

function loadHistory(): HistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return createStarterHistory();
    const parsed = JSON.parse(raw) as HistoryItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return createStarterHistory();
    }
    return parsed;
  } catch {
    return createStarterHistory();
  }
}

function loadSettings(): TypingSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    let smoothCaret: TypingSettings['smoothCaret'] = DEFAULT_SETTINGS.smoothCaret;
    if (
      parsed.smoothCaret === 'off' ||
      parsed.smoothCaret === 'fast' ||
      parsed.smoothCaret === 'medium' ||
      parsed.smoothCaret === 'slow'
    ) {
      smoothCaret = parsed.smoothCaret;
    } else if (typeof parsed.smoothCaret === 'boolean') {
      smoothCaret = parsed.smoothCaret ? 'medium' : 'off';
    }

    const caretStyle: TypingSettings['caretStyle'] =
      parsed.caretStyle === 'default' ||
      parsed.caretStyle === 'block' ||
      parsed.caretStyle === 'outline' ||
      parsed.caretStyle === 'underline'
        ? parsed.caretStyle
        : DEFAULT_SETTINGS.caretStyle;

    const theme: ThemeId =
      parsed.theme === 'serika' ||
      parsed.theme === 'nord' ||
      parsed.theme === 'tokyo' ||
      parsed.theme === 'paper'
        ? parsed.theme
        : DEFAULT_SETTINGS.theme;

    const soundProfile: SoundProfile =
      parsed.soundProfile === 'off' ||
      parsed.soundProfile === 'thocky' ||
      parsed.soundProfile === 'creamy' ||
      parsed.soundProfile === 'tactile' ||
      parsed.soundProfile === 'clicky'
        ? parsed.soundProfile
        : parsed.soundEnabled === true
          ? 'thocky'
          : 'off';

    const recallLevel: RecallLevel =
      parsed.recallLevel === 'full' ||
      parsed.recallLevel === 'fade' ||
      parsed.recallLevel === 'blind'
        ? parsed.recallLevel
        : 'full';

    return {
      ...DEFAULT_SETTINGS,
      ...(parsed as Partial<TypingSettings>),
      smoothCaret,
      caretStyle,
      theme,
      soundProfile,
      soundEnabled: soundProfile !== 'off',
      recallLevel,
      syntaxHighlighting:
        typeof parsed.syntaxHighlighting === 'boolean' ? parsed.syntaxHighlighting : true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadProfile(): UserProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return {
      ...DEFAULT_PROFILE,
      ...parsed,
      dailyLogs: parsed.dailyLogs && typeof parsed.dailyLogs === 'object' ? parsed.dailyLogs : {},
      sessionHistory: Array.isArray(parsed.sessionHistory) ? parsed.sessionHistory : [],
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export interface SnippetPayload {
  title?: string;
  content: string;
  mode: InputMode;
  language?: CodeLanguage;
  question?: string;
  expectedOutput?: string;
  qaItems?: QAItem[];
  sourceTag?: string;
  dsaProblemId?: string;
  dsaCategory?: HistoryItem['dsaCategory'];
}

const COMPLETED_DSA_STORAGE_KEY = 'typebench_completed_dsa_v1';
const CUSTOM_DSA_STORAGE_KEY = 'typebench_custom_dsa_v1';
const CUSTOM_DSA_CATS_STORAGE_KEY = 'typebench_custom_dsa_cats_v1';

function loadCompletedDsaIds(): string[] {
  try {
    const raw = window.localStorage.getItem(COMPLETED_DSA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function loadCustomDsaProblems(): DsaProblem[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_DSA_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DsaProblem[]) : [];
  } catch {
    return [];
  }
}

function loadCustomDsaCategories(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_DSA_CATS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function useTypingHistory(
  authToken: string | null = null,
  authenticatedUserId: string | null = null
) {
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());
  const [settings, setSettings] = useState<TypingSettings>(() => loadSettings());
  const [profile, setProfile] = useState<UserProfile>(() => loadProfile());
  const [completedDsaIds, setCompletedDsaIds] = useState<string[]>(() => loadCompletedDsaIds());
  const [customDsaProblems, setCustomDsaProblems] = useState<DsaProblem[]>(() =>
    loadCustomDsaProblems()
  );
  const [customDsaCategories, setCustomDsaCategories] = useState<string[]>(() =>
    loadCustomDsaCategories()
  );
  const [resumeState, setResumeState] = useState<WorkspaceResumeState>({
    view: 'home',
    activeItemId: null,
  });
  const [hydrationVersion, setHydrationVersion] = useState(0);

  const authTokenRef = useRef<string | null>(authToken);
  authTokenRef.current = authToken;

  // Hydrate full workspace from Django SQLite database on mount and auth changes
  useEffect(() => {
    let cancelled = false;
    void fetchWorkspaceBootstrap(authToken).then((data) => {
      if (cancelled || !data) return;
      setHistory(data.history);
      setSettings(data.settings);
      setProfile(data.profile);
      setCompletedDsaIds(data.completedDsaIds);
      setCustomDsaProblems(data.customDsaProblems);
      setCustomDsaCategories(data.customDsaCategories);
      if (data.resumeState) {
        setResumeState(data.resumeState);
      }
      setHydrationVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [authToken, authenticatedUserId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_DSA_STORAGE_KEY, JSON.stringify(customDsaProblems));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [customDsaProblems]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_DSA_CATS_STORAGE_KEY, JSON.stringify(customDsaCategories));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [customDsaCategories]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(COMPLETED_DSA_STORAGE_KEY, JSON.stringify(completedDsaIds));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [completedDsaIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors gracefully
    }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', settings.theme);
    }
  }, [settings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [profile]);

  const addOrSelectSnippet = useCallback((input: SnippetPayload): HistoryItem => {
    const now = Date.now();
    const trimmedTitle = input.title?.trim();
    const resolvedTitle =
      trimmedTitle && trimmedTitle.length > 0
        ? trimmedTitle
        : deriveSnippetTitle(
            input.content,
            input.mode,
            input.language,
            input.qaItems,
            input.question
          );

    const newItem: HistoryItem = {
      id: `item_${now}_${Math.random().toString(36).slice(2, 7)}`,
      title: resolvedTitle,
      content: input.content,
      mode: input.mode,
      language: input.mode === 'code' ? input.language ?? 'Custom' : undefined,
      question: input.mode === 'code' ? input.question?.trim() || undefined : undefined,
      expectedOutput:
        input.mode === 'code' ? input.expectedOutput?.trim() || undefined : undefined,
      qaItems: input.mode === 'qa' ? input.qaItems : undefined,
      createdAt: now,
      lastPracticedAt: now,
      attempts: 0,
      bestWpm: null,
      bestAccuracy: null,
      lastResult: null,
      recentResults: [],
      srsStage: 'new',
      srsIntervalDays: 0,
      srsStreak: 0,
      sourceTag: input.sourceTag,
      dsaProblemId: input.dsaProblemId,
      dsaCategory: input.dsaCategory,
    };

    setHistory((prev) => [newItem, ...prev]);
    void createSnippetApi(newItem.id, input, authTokenRef.current);
    return newItem;
  }, []);

  const markDsaCompleted = useCallback((dsaId: string) => {
    setCompletedDsaIds((prev) => (prev.includes(dsaId) ? prev : [...prev, dsaId]));
    void completeDsaApi(dsaId, authTokenRef.current);
  }, []);

  const mergeCompletedDsaIds = useCallback((ids: string[]) => {
    setCompletedDsaIds((prev) => Array.from(new Set([...prev, ...ids])));
  }, []);

  const updateItemContent = useCallback((id: string, updates: SnippetPayload) => {
    const now = Date.now();
    setHistory((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const resolvedTitle =
          updates.title?.trim() ||
          deriveSnippetTitle(
            updates.content,
            updates.mode,
            updates.language,
            updates.qaItems,
            updates.question
          );
        return {
          ...item,
          title: resolvedTitle,
          content: updates.content,
          mode: updates.mode,
          language: updates.mode === 'code' ? updates.language ?? 'Custom' : undefined,
          question: updates.mode === 'code' ? updates.question?.trim() || undefined : undefined,
          expectedOutput:
            updates.mode === 'code' ? updates.expectedOutput?.trim() || undefined : undefined,
          qaItems: updates.mode === 'qa' ? updates.qaItems : undefined,
          lastPracticedAt: now,
        };
      })
    );
    void updateSnippetApi(id, updates, authTokenRef.current);
  }, []);

  const recordResult = useCallback(
    (itemId: string, result: TypingResult, completedDsaId?: string) => {
      const now = Date.now();
      let matchedItemTitle = 'Practice Session';
      let matchedItemMode: InputMode = 'text';

      setHistory((prev) => {
        const updated = prev.map((item) => {
          if (item.id !== itemId) return item;
          matchedItemTitle = item.title;
          matchedItemMode = item.mode;
          const bestWpm = item.bestWpm === null ? result.wpm : Math.max(item.bestWpm, result.wpm);
          const bestAccuracy =
            item.bestAccuracy === null
              ? result.accuracy
              : Math.max(item.bestAccuracy, result.accuracy);

          const srs = computeNextSrsSchedule(item, result);

          return {
            ...item,
            lastPracticedAt: now,
            attempts: item.attempts + 1,
            bestWpm,
            bestAccuracy,
            lastResult: result,
            recentResults: [result, ...item.recentResults].slice(0, 15),
            srsIntervalDays: srs.srsIntervalDays,
            srsNextReviewAt: srs.srsNextReviewAt,
            srsStage: srs.srsStage,
            srsStreak: srs.srsStreak,
          };
        });

        const target = updated.find((i) => i.id === itemId);
        const rest = updated.filter((i) => i.id !== itemId);
        return target ? [target, ...rest] : updated;
      });

      const dateKey = toDateKey(now);
      setProfile((prev) => {
        const existing = prev.dailyLogs[dateKey];
        const nextSessions = (existing?.sessions ?? 0) + 1;
        const nextAvgWpm = existing
          ? (existing.avgWpm * existing.sessions + result.wpm) / nextSessions
          : result.wpm;
        const nextAvgAcc = existing
          ? (existing.avgAccuracy * existing.sessions + result.accuracy) / nextSessions
          : result.accuracy;

        return {
          ...prev,
          dailyLogs: {
            ...prev.dailyLogs,
            [dateKey]: {
              date: dateKey,
              sessions: nextSessions,
              totalSeconds: (existing?.totalSeconds ?? 0) + Math.round(result.durationSec),
              avgWpm: Math.round(nextAvgWpm * 10) / 10,
              bestWpm: Math.max(existing?.bestWpm ?? 0, Math.round(result.wpm)),
              avgAccuracy: Math.round(nextAvgAcc * 10) / 10,
            },
          },
          sessionHistory: [
            ...prev.sessionHistory,
            {
              timestamp: now,
              wpm: Math.round(result.wpm),
              accuracy: Math.round(result.accuracy * 10) / 10,
              mode: matchedItemMode,
              durationSec: Math.round(result.durationSec),
              title: matchedItemTitle,
            },
          ].slice(-120),
        };
      });

      void recordSnippetResultApi(itemId, result, dateKey, completedDsaId, authTokenRef.current).then(
        (synced) => {
          if (!synced) return;
          if (synced.item) {
            const serverItem = synced.item;
            setHistory((prev) =>
              prev.map((h) => (h.id === serverItem.id ? { ...h, ...serverItem } : h))
            );
          }
          if (synced.completedDsaIds) {
            setCompletedDsaIds(synced.completedDsaIds);
          }
        }
      );
    },
    []
  );

  const touchItem = useCallback((itemId: string) => {
    const now = Date.now();
    setHistory((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, lastPracticedAt: now } : item))
    );
    void touchSnippetApi(itemId, authTokenRef.current);
  }, []);

  const deleteItem = useCallback((itemId: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== itemId));
    void deleteSnippetApi(itemId, authTokenRef.current);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    setResumeState((prev) => ({
      ...prev,
      view: 'home',
      activeItemId: null,
      activeResultId: null,
      typingDraft: null,
    }));
    void clearSnippetsApi(authTokenRef.current);
    void updateWorkspaceStateApi(
      { view: 'home', activeItemId: null, activeResultId: null, typingDraft: null },
      authTokenRef.current
    );
  }, []);

  const updateResumeState = useCallback((updates: Partial<WorkspaceResumeState>) => {
    setResumeState((prev) => ({ ...prev, ...updates }));
    void updateWorkspaceStateApi(updates, authTokenRef.current);
  }, []);

  const updateSetting = useCallback(
    <K extends keyof TypingSettings>(key: K, value: TypingSettings[K]) => {
      setSettings((prev) => {
        if (key === 'soundProfile') {
          const profileVal = value as SoundProfile;
          const next = { ...prev, soundProfile: profileVal, soundEnabled: profileVal !== 'off' };
          void updateSettingsApi({ soundProfile: profileVal, soundEnabled: profileVal !== 'off' }, authTokenRef.current);
          return next;
        }
        void updateSettingsApi({ [key]: value } as Partial<TypingSettings>, authTokenRef.current);
        return { ...prev, [key]: value };
      });
    },
    []
  );

  const updateProfile = useCallback(
    (updates: Partial<Pick<UserProfile, 'displayName' | 'dailyGoalSessions' | 'plan'>>) => {
      setProfile((prev) => ({ ...prev, ...updates }));
      void updateProfileApi(updates, authTokenRef.current);
    },
    []
  );

  const addCustomDsaProblem = useCallback((prob: DsaProblem) => {
    setCustomDsaProblems((prev) =>
      prev.some((p) => p.id === prob.id) ? prev : [...prev, prob]
    );
    void createCustomDsaProblemApi(prob, authTokenRef.current);
  }, []);

  const deleteCustomDsaProblem = useCallback((id: string) => {
    setCustomDsaProblems((prev) => prev.filter((p) => p.id !== id));
    void deleteCustomDsaProblemApi(id, authTokenRef.current);
  }, []);

  const addCustomDsaCategory = useCallback((name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) return '';
    setCustomDsaCategories((prev) =>
      prev.some((c) => c.toLowerCase() === trimmed.toLowerCase()) ? prev : [...prev, trimmed]
    );
    void addCustomDsaCategoryApi(trimmed, authTokenRef.current);
    return trimmed;
  }, []);

  const deleteCustomDsaCategory = useCallback((name: string) => {
    setCustomDsaCategories((prev) => prev.filter((c) => c !== name));
    setCustomDsaProblems((prev) => prev.filter((p) => p.category !== name));
    void deleteCustomDsaCategoryApi(name, authTokenRef.current);
  }, []);

  return {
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
    mergeCompletedDsaIds,
    addCustomDsaProblem,
    deleteCustomDsaProblem,
    addCustomDsaCategory,
    deleteCustomDsaCategory,
  };
}
