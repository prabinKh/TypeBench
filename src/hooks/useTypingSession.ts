import { useCallback, useEffect, useRef, useState } from 'react';
import type { TypingProgressDraft } from '../engine/apiClient';
import { playKeySound } from '../engine/sound';
import { buildTypingResult, calculateLiveMetrics, formatCharDisplay } from '../engine/typingMetrics';
import {
  CharState,
  InputMode,
  KeystrokeLog,
  LiveMetrics,
  QAItem,
  TypingResult,
  TypingSettings,
} from '../types/typing';

export type SessionStatus = 'idle' | 'running' | 'finished';

export interface EngineStepPayload {
  cursor: number;
  prevCursor: number;
  changedIndices: number[];
  charStates: CharState[];
  typedChars: string[];
  status: SessionStatus;
  isReset: boolean;
}

export interface ActiveErrorHint {
  expected: string;
  typed: string;
}

interface UseTypingSessionProps {
  itemId?: string;
  text: string;
  mode: InputMode;
  qaItems?: QAItem[];
  hasExpectedOutput?: boolean;
  sessionKey: number;
  settings: TypingSettings;
  initialDraft?: TypingProgressDraft | null;
  onDraftChange?: (draft: TypingProgressDraft | null) => void;
  onStep: (payload: EngineStepPayload) => void;
  onComplete: (result: TypingResult) => void;
  onReadyToRun?: (result: TypingResult) => void;
  onProgressTick?: (progress: number, wpm: number, accuracy: number) => void;
}

interface InternalEngineState {
  status: SessionStatus;
  cursor: number;
  charStates: CharState[];
  typedChars: string[];
  hadErrorAt: boolean[];
  keystrokes: KeystrokeLog[];
  backspaces: number;
  startTimeMs: number | null;
  lastKeyTimeMs: number | null;
}

function createInitialState(text: string): InternalEngineState {
  return {
    status: 'idle',
    cursor: 0,
    charStates: new Array<CharState>(text.length).fill('untyped'),
    typedChars: new Array<string>(text.length).fill(''),
    hadErrorAt: new Array<boolean>(text.length).fill(false),
    keystrokes: [],
    backspaces: 0,
    startTimeMs: null,
    lastKeyTimeMs: null,
  };
}

function countUnfixedErrors(charStates: CharState[], limit: number): number {
  let count = 0;
  for (let i = 0; i < limit && i < charStates.length; i++) {
    if (charStates[i] === 'incorrect') count++;
  }
  return count;
}

export function useTypingSession({
  itemId,
  text,
  mode,
  qaItems,
  hasExpectedOutput = false,
  sessionKey,
  settings,
  initialDraft = null,
  onDraftChange,
  onStep,
  onComplete,
  onReadyToRun,
  onProgressTick,
}: UseTypingSessionProps) {
  const engineRef = useRef<InternalEngineState>(createInitialState(text));
  const settingsRef = useRef(settings);
  const onStepRef = useRef(onStep);
  const onCompleteRef = useRef(onComplete);
  const onReadyToRunRef = useRef(onReadyToRun);
  const onProgressTickRef = useRef(onProgressTick);
  const onDraftChangeRef = useRef(onDraftChange);
  const itemIdRef = useRef(itemId);
  const initialDraftRef = useRef(initialDraft);
  const draftTimerRef = useRef<number | null>(null);
  const textRef = useRef(text);
  const modeRef = useRef(mode);
  const qaItemsRef = useRef(qaItems);
  const hasExpectedOutputRef = useRef(hasExpectedOutput);
  const lastHudSyncRef = useRef<number>(0);

  settingsRef.current = settings;
  onStepRef.current = onStep;
  onCompleteRef.current = onComplete;
  onReadyToRunRef.current = onReadyToRun;
  onProgressTickRef.current = onProgressTick;
  onDraftChangeRef.current = onDraftChange;
  itemIdRef.current = itemId;
  initialDraftRef.current = initialDraft;
  textRef.current = text;
  modeRef.current = mode;
  qaItemsRef.current = qaItems;
  hasExpectedOutputRef.current = hasExpectedOutput;

  const [status, setStatus] = useState<SessionStatus>('idle');
  const [cursorSnapshot, setCursorSnapshot] = useState(0);
  const [unfixedErrors, setUnfixedErrors] = useState(0);
  const [readyToRun, setReadyToRun] = useState(false);
  const [completedResult, setCompletedResult] = useState<TypingResult | null>(null);
  const [activeErrorHint, setActiveErrorHint] = useState<ActiveErrorHint | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics>(() => ({
    wpm: 0,
    rawWpm: 0,
    cpm: 0,
    accuracy: 100,
    elapsedSec: 0,
    errors: 0,
    progress: 0,
    typedCount: 0,
    totalCount: text.length,
  }));

  const computeAndSetHud = useCallback((nowMs?: number, force = false) => {
    const now = nowMs ?? performance.now();
    if (!force && now - lastHudSyncRef.current < 100) return;
    lastHudSyncRef.current = now;

    const eng = engineRef.current;
    const elapsedMs = eng.startTimeMs !== null ? now - eng.startTimeMs : 0;
    const totalKeystrokes = eng.keystrokes.length;
    let correctKeystrokes = 0;
    for (let i = 0; i < totalKeystrokes; i++) {
      if (eng.keystrokes[i].isCorrect) correctKeystrokes++;
    }
    const incorrectKeystrokes = totalKeystrokes - correctKeystrokes;

    setStatus(eng.status);
    setCursorSnapshot(eng.cursor);
    setUnfixedErrors(countUnfixedErrors(eng.charStates, eng.cursor));
    const computedMetrics = calculateLiveMetrics({
      charStates: eng.charStates,
      cursor: eng.cursor,
      totalKeystrokes,
      correctKeystrokes,
      incorrectKeystrokes,
      elapsedMs,
      totalChars: textRef.current.length,
    });
    setLiveMetrics(computedMetrics);
    if (eng.status === 'running') {
      onProgressTickRef.current?.(
        computedMetrics.progress,
        computedMetrics.wpm,
        computedMetrics.accuracy
      );
    }
  }, []);

  const flushDraftNow = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const eng = engineRef.current;
    const id = itemIdRef.current;
    if (!id || !onDraftChangeRef.current) return;
    if (eng.status === 'running' && eng.cursor > 0) {
      const elapsedMs =
        eng.startTimeMs !== null ? Math.max(0, Math.round(performance.now() - eng.startTimeMs)) : 0;
      onDraftChangeRef.current({
        itemId: id,
        cursor: eng.cursor,
        typedChars: [...eng.typedChars],
        charStates: [...eng.charStates],
        elapsedMs,
        savedAt: Date.now(),
      });
    }
  }, []);

  const scheduleDraftSave = useCallback(() => {
    if (!itemIdRef.current || !onDraftChangeRef.current) return;
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
    }
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null;
      flushDraftNow();
    }, 800);
  }, [flushDraftNow]);

  const reset = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    onDraftChangeRef.current?.(null);
    const fresh = createInitialState(textRef.current);
    engineRef.current = fresh;
    setActiveErrorHint(null);
    setReadyToRun(false);
    setCompletedResult(null);
    setUnfixedErrors(0);
    onStepRef.current({
      cursor: 0,
      prevCursor: 0,
      changedIndices: [],
      charStates: fresh.charStates,
      typedChars: fresh.typedChars,
      status: 'idle',
      isReset: true,
    });
    computeAndSetHud(performance.now(), true);
  }, [computeAndSetHud]);

  // Reset or restore saved draft whenever text or sessionKey changes
  useEffect(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    const fresh = createInitialState(text);
    const draft = initialDraftRef.current;
    if (
      draft &&
      itemIdRef.current &&
      draft.itemId === itemIdRef.current &&
      draft.cursor > 0 &&
      draft.cursor <= text.length &&
      draft.charStates.length === text.length &&
      draft.typedChars.length === text.length
    ) {
      fresh.cursor = draft.cursor;
      fresh.charStates = [...draft.charStates];
      fresh.typedChars = [...draft.typedChars];
      fresh.status = 'running';
      fresh.startTimeMs = performance.now() - Math.max(0, draft.elapsedMs || 0);
      fresh.lastKeyTimeMs = performance.now();
      for (let i = 0; i < draft.cursor; i++) {
        const st = draft.charStates[i];
        if (st === 'correct' || st === 'incorrect') {
          fresh.hadErrorAt[i] = st === 'incorrect';
          fresh.keystrokes.push({
            index: i,
            expected: text[i],
            typed: draft.typedChars[i] ?? '',
            isCorrect: st === 'correct',
            timestampMs: 0,
            latencyMs: 0,
          });
        }
      }
    }

    engineRef.current = fresh;
    setActiveErrorHint(null);
    setReadyToRun(false);
    setCompletedResult(null);
    setUnfixedErrors(countUnfixedErrors(fresh.charStates, fresh.cursor));
    onStepRef.current({
      cursor: fresh.cursor,
      prevCursor: 0,
      changedIndices: [],
      charStates: fresh.charStates,
      typedChars: fresh.typedChars,
      status: fresh.status,
      isReset: true,
    });
    computeAndSetHud(performance.now(), true);
  }, [text, sessionKey, computeAndSetHud]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushDraftNow();
      }
    };
    window.addEventListener('pagehide', flushDraftNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushDraftNow);
      document.removeEventListener('visibilitychange', onVisibility);
      flushDraftNow();
    };
  }, [flushDraftNow]);

  // Live metrics interval (isolated from text canvas)
  useEffect(() => {
    if (status !== 'running') return;

    const timer = window.setInterval(() => {
      const eng = engineRef.current;
      if (eng.status !== 'running' || eng.startTimeMs === null) return;

      const now = performance.now();
      const elapsedMs = now - eng.startTimeMs;

      let correctKeystrokes = 0;
      for (let i = 0; i < eng.keystrokes.length; i++) {
        if (eng.keystrokes[i].isCorrect) correctKeystrokes++;
      }
      const totalKeystrokes = eng.keystrokes.length;
      const incorrectKeystrokes = totalKeystrokes - correctKeystrokes;

      const metrics = calculateLiveMetrics({
        charStates: eng.charStates,
        cursor: eng.cursor,
        totalKeystrokes,
        correctKeystrokes,
        incorrectKeystrokes,
        elapsedMs,
        totalChars: textRef.current.length,
      });

      lastHudSyncRef.current = now;
      setCursorSnapshot(eng.cursor);
      setUnfixedErrors(countUnfixedErrors(eng.charStates, eng.cursor));
      setLiveMetrics(metrics);
    }, 150);

    return () => window.clearInterval(timer);
  }, [status]);

  const finishSession = useCallback(
    (nowMs: number, holdForRun = false) => {
      const eng = engineRef.current;
      if (eng.status === 'finished') return;

      eng.status = 'finished';
      const durationMs = eng.startTimeMs !== null ? Math.max(100, nowMs - eng.startTimeMs) : 100;

      const result: TypingResult = {
        ...buildTypingResult({
          text: textRef.current,
          charStates: eng.charStates,
          typedChars: eng.typedChars,
          hadErrorAt: eng.hadErrorAt,
          keystrokes: eng.keystrokes,
          backspaces: eng.backspaces,
          durationMs,
          cursor: eng.cursor,
          qaItems: qaItemsRef.current,
        }),
        recallLevel: settingsRef.current.recallLevel,
      };

      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      onDraftChangeRef.current?.(null);

      setCompletedResult(result);
      computeAndSetHud(nowMs, true);

      if (holdForRun) {
        setReadyToRun(true);
        onReadyToRunRef.current?.(result);
      } else {
        onCompleteRef.current(result);
      }
    },
    [computeAndSetHud]
  );

  const checkCompletion = useCallback(
    (now: number) => {
      const eng = engineRef.current;
      if (eng.cursor < textRef.current.length) return false;

      if (hasExpectedOutputRef.current) {
        const remainingErrors = countUnfixedErrors(eng.charStates, textRef.current.length);
        if (remainingErrors > 0) {
          // Stay active at end of text so user can press Backspace and fix errors to unlock Run
          computeAndSetHud(now, true);
          return false;
        }
        // All characters typed & 100% correct -> freeze timer and unlock Run button!
        finishSession(now, true);
        return true;
      }

      finishSession(now, false);
      return true;
    },
    [computeAndSetHud, finishSession]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const eng = engineRef.current;
      const currentText = textRef.current;
      const currentSettings = settingsRef.current;

      if (currentText.length === 0) return;

      // Quick restart with Escape (even when waiting on Run Code)
      if (e.key === 'Escape') {
        e.preventDefault();
        reset();
        return;
      }

      if (eng.status === 'finished') return;

      if ((e.ctrlKey || e.metaKey) && e.key !== 'Backspace') {
        return;
      }

      // Handle Backspace & Ctrl/Alt+Backspace
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (eng.cursor <= 0) return;

        const prevCursor = eng.cursor;
        const changedIndices: number[] = [];

        eng.backspaces++;
        if (currentSettings.soundProfile !== 'off') {
          playKeySound('backspace', currentSettings.soundProfile);
        }

        const isWordDelete = e.ctrlKey || e.altKey || e.metaKey;
        if (isWordDelete) {
          while (eng.cursor > 0 && eng.charStates[eng.cursor - 1] === 'auto') {
            eng.cursor--;
            eng.charStates[eng.cursor] = 'untyped';
            eng.typedChars[eng.cursor] = '';
            changedIndices.push(eng.cursor);
          }
          while (eng.cursor > 0 && /\s/.test(currentText[eng.cursor - 1])) {
            eng.cursor--;
            eng.charStates[eng.cursor] = 'untyped';
            eng.typedChars[eng.cursor] = '';
            changedIndices.push(eng.cursor);
          }
          while (eng.cursor > 0 && !/\s/.test(currentText[eng.cursor - 1])) {
            eng.cursor--;
            eng.charStates[eng.cursor] = 'untyped';
            eng.typedChars[eng.cursor] = '';
            changedIndices.push(eng.cursor);
          }
        } else {
          while (eng.cursor > 0 && eng.charStates[eng.cursor - 1] === 'auto') {
            eng.cursor--;
            eng.charStates[eng.cursor] = 'untyped';
            eng.typedChars[eng.cursor] = '';
            changedIndices.push(eng.cursor);
          }
          if (eng.cursor > 0) {
            eng.cursor--;
            eng.charStates[eng.cursor] = 'untyped';
            eng.typedChars[eng.cursor] = '';
            changedIndices.push(eng.cursor);
          }
        }

        onStepRef.current({
          cursor: eng.cursor,
          prevCursor,
          changedIndices,
          charStates: eng.charStates,
          typedChars: eng.typedChars,
          status: eng.status,
          isReset: false,
        });

        setActiveErrorHint(null);
        computeAndSetHud(performance.now(), true);
        scheduleDraftSave();
        return;
      }

      // If already at the end with unfixed errors (waiting for Backspace), block extra typing
      if (eng.cursor >= currentText.length) {
        if (e.key.length === 1 || e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          if (currentSettings.soundProfile !== 'off') {
            playKeySound('error', currentSettings.soundProfile);
          }
        }
        return;
      }

      // Handle Tab inside Code Mode
      if (e.key === 'Tab') {
        e.preventDefault();
        if (modeRef.current === 'code' && currentText[eng.cursor] === ' ') {
          const now = performance.now();
          const wasIdle = eng.status === 'idle';
          if (wasIdle) {
            eng.status = 'running';
            eng.startTimeMs = now;
            eng.lastKeyTimeMs = now;
          }
          const latencyMs = eng.lastKeyTimeMs !== null ? now - eng.lastKeyTimeMs : 0;
          eng.lastKeyTimeMs = now;

          const prevCursor = eng.cursor;
          const changedIndices: number[] = [];
          let consumed = 0;

          while (
            consumed < 4 &&
            eng.cursor < currentText.length &&
            currentText[eng.cursor] === ' '
          ) {
            eng.charStates[eng.cursor] = 'correct';
            eng.typedChars[eng.cursor] = ' ';
            changedIndices.push(eng.cursor);
            eng.keystrokes.push({
              index: eng.cursor,
              expected: ' ',
              typed: ' ',
              isCorrect: true,
              timestampMs: now - (eng.startTimeMs ?? now),
              latencyMs: consumed === 0 ? latencyMs : 0,
            });
            eng.cursor++;
            consumed++;
          }
          if (currentSettings.soundProfile !== 'off') {
            playKeySound('hit', currentSettings.soundProfile);
          }

          onStepRef.current({
            cursor: eng.cursor,
            prevCursor,
            changedIndices,
            charStates: eng.charStates,
            typedChars: eng.typedChars,
            status: eng.status,
            isReset: false,
          });

          if (!checkCompletion(now)) {
            computeAndSetHud(now, wasIdle);
          }
        }
        return;
      }

      let typedChar: string | null = null;
      if (e.key === 'Enter') {
        typedChar = '\n';
      } else if (e.key.length === 1) {
        typedChar = e.key;
      } else {
        return;
      }

      e.preventDefault();

      const now = performance.now();
      const wasIdle = eng.status === 'idle';
      if (wasIdle) {
        eng.status = 'running';
        eng.startTimeMs = now;
        eng.lastKeyTimeMs = now;
      }

      const prevCursor = eng.cursor;
      const expectedChar = currentText[eng.cursor];
      const latencyMs = eng.lastKeyTimeMs !== null ? now - eng.lastKeyTimeMs : 0;
      eng.lastKeyTimeMs = now;

      const isCorrect = typedChar === expectedChar;
      const changedIndices: number[] = [eng.cursor];

      eng.keystrokes.push({
        index: eng.cursor,
        expected: expectedChar,
        typed: typedChar,
        isCorrect,
        timestampMs: now - (eng.startTimeMs ?? now),
        latencyMs,
      });

      if (!isCorrect) {
        eng.hadErrorAt[eng.cursor] = true;
        eng.charStates[eng.cursor] = 'incorrect';
        eng.typedChars[eng.cursor] = typedChar;
        if (currentSettings.soundProfile !== 'off') {
          playKeySound('error', currentSettings.soundProfile);
        }

        if (!currentSettings.stopOnError) {
          eng.cursor++;
        }

        onStepRef.current({
          cursor: eng.cursor,
          prevCursor,
          changedIndices,
          charStates: eng.charStates,
          typedChars: eng.typedChars,
          status: eng.status,
          isReset: false,
        });

        setActiveErrorHint({
          expected: formatCharDisplay(expectedChar),
          typed: formatCharDisplay(typedChar),
        });
      } else {
        eng.charStates[eng.cursor] = 'correct';
        eng.typedChars[eng.cursor] = typedChar;
        if (currentSettings.soundProfile !== 'off') {
          playKeySound('hit', currentSettings.soundProfile);
        }
        eng.cursor++;

        if (
          expectedChar === '\n' &&
          modeRef.current === 'code' &&
          currentSettings.autoIndent
        ) {
          while (eng.cursor < currentText.length && currentText[eng.cursor] === ' ') {
            eng.charStates[eng.cursor] = 'auto';
            eng.typedChars[eng.cursor] = ' ';
            changedIndices.push(eng.cursor);
            eng.cursor++;
          }
        }

        onStepRef.current({
          cursor: eng.cursor,
          prevCursor,
          changedIndices,
          charStates: eng.charStates,
          typedChars: eng.typedChars,
          status: eng.status,
          isReset: false,
        });

        setActiveErrorHint((prev) => (prev !== null ? null : prev));
      }

      if (!checkCompletion(now)) {
        computeAndSetHud(now, wasIdle || !isCorrect || eng.cursor >= currentText.length);
        scheduleDraftSave();
      }
    },
    [checkCompletion, computeAndSetHud, reset, scheduleDraftSave]
  );

  const finishEarly = useCallback(() => {
    const eng = engineRef.current;
    if (eng.status === 'finished' && completedResult) {
      onCompleteRef.current(completedResult);
      return;
    }
    if (eng.status !== 'running' || eng.keystrokes.length === 0) return;
    finishSession(performance.now(), false);
  }, [completedResult, finishSession]);

  return {
    status,
    cursorSnapshot,
    unfixedErrors,
    readyToRun,
    completedResult,
    activeErrorHint,
    liveMetrics,
    handleKeyDown,
    reset,
    finishEarly,
  };
}
