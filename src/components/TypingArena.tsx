import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart2,
  Check,
  CheckCircle2,
  Code2,
  CornerDownLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MoveHorizontal,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  ShieldAlert,
  Terminal,
  TextCursor,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { buildApiHeaders, TypingProgressDraft } from '../engine/apiClient';
import { CodeRunResult, executeTypedCode } from '../engine/codeRunner';
import { playKeySound } from '../engine/sound';
import { computeSyntaxMap, syntaxKindToClass } from '../engine/syntaxHighlighter';
import { formatDuration } from '../engine/typingMetrics';
import { EngineStepPayload, useTypingSession } from '../hooks/useTypingSession';
import {
  CaretStyle,
  CharState,
  HistoryItem,
  QAItem,
  RecallLevel,
  SmoothCaretSpeed,
  SoundProfile,
  TypingResult,
  TypingSettings,
} from '../types/typing';

interface TypingArenaProps {
  item: HistoryItem;
  sessionKey: number;
  settings: TypingSettings;
  initialDraft?: TypingProgressDraft | null;
  onDraftChange?: (draft: TypingProgressDraft | null) => void;
  nextDsaProblemTitle?: string | null;
  onStartNextDsaProblem?: () => void;
  onUpdateSetting: <K extends keyof TypingSettings>(key: K, value: TypingSettings[K]) => void;
  onComplete: (result: TypingResult) => void;
  onRecordResultOnly: (result: TypingResult) => void;
  onRestart: () => void;
  onEditInput: () => void;
}

interface CharEntry {
  ch: string;
  idx: number;
}

interface TokenGroup {
  id: string;
  type: 'word' | 'space' | 'newline';
  startIdx: number;
  endIdx: number;
  chars: CharEntry[];
}

interface TextLine {
  lineIndex: number;
  tokens: TokenGroup[];
}

interface QASection {
  qaIndex: number;
  question: string;
  startIdx: number;
  endIdx: number;
  lines: TextLine[];
}

interface LetterRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface CaretPose {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SMOOTH_LAMBDA: Record<SmoothCaretSpeed, number> = {
  off: 0,
  fast: 34,
  medium: 22,
  slow: 14,
};

const SMOOTH_CYCLE: SmoothCaretSpeed[] = ['medium', 'fast', 'slow', 'off'];
const CARET_STYLE_CYCLE: CaretStyle[] = ['default', 'block', 'outline', 'underline'];
const SOUND_PROFILE_CYCLE: SoundProfile[] = ['off', 'thocky', 'creamy', 'tactile', 'clicky'];
const RECALL_CYCLE: RecallLevel[] = ['full', 'fade', 'blind'];

const CARET_STYLE_LABELS: Record<CaretStyle, string> = {
  default: 'Bar',
  block: 'Block',
  outline: 'Outline',
  underline: 'Line',
};

const SMOOTH_SPEED_LABELS: Record<SmoothCaretSpeed, string> = {
  off: 'Off',
  fast: 'Fast',
  medium: 'Medium',
  slow: 'Slow',
};

const SOUND_LABELS: Record<SoundProfile, string> = {
  off: 'Off',
  thocky: 'Thocky',
  creamy: 'Creamy',
  tactile: 'Tactile',
  clicky: 'Clicky',
};

const RECALL_LABELS: Record<RecallLevel, string> = {
  full: 'Full',
  fade: 'Fade 40%',
  blind: 'Blind',
};

/**
 * Deterministically selects ~40% of substantive words (>= 4 chars) to blur in Fade Recall Mode.
 */
function computeFadeMask(chars: string[]): boolean[] {
  const mask = new Array<boolean>(chars.length).fill(false);
  let i = 0;
  let wordIdx = 0;
  while (i < chars.length) {
    if (chars[i] === ' ' || chars[i] === '\n') {
      i++;
      continue;
    }
    const start = i;
    while (i < chars.length && chars[i] !== ' ' && chars[i] !== '\n') {
      i++;
    }
    const len = i - start;
    if (len >= 4) {
      // Deterministic ~40% pattern (positions 1, 3 out of every 5 qualifying words)
      if (wordIdx % 5 === 1 || wordIdx % 5 === 3) {
        for (let k = start; k < i; k++) {
          mask[k] = true;
        }
      }
      wordIdx++;
    }
  }
  return mask;
}

function tokenizeRangeIntoLines(chars: string[], startOffset: number, endExclusive: number): TextLine[] {
  const lines: TextLine[] = [];
  let currentTokens: TokenGroup[] = [];
  let lineIndex = 0;
  let i = startOffset;

  while (i < endExclusive) {
    const ch = chars[i];
    if (ch === '\n') {
      currentTokens.push({
        id: `nl-${i}`,
        type: 'newline',
        startIdx: i,
        endIdx: i,
        chars: [{ ch, idx: i }],
      });
      lines.push({ lineIndex, tokens: currentTokens });
      lineIndex++;
      currentTokens = [];
      i++;
      continue;
    }

    if (ch === ' ') {
      const start = i;
      const spaceChars: CharEntry[] = [];
      while (i < endExclusive && chars[i] === ' ') {
        spaceChars.push({ ch: chars[i], idx: i });
        i++;
      }
      currentTokens.push({
        id: `sp-${start}`,
        type: 'space',
        startIdx: start,
        endIdx: i - 1,
        chars: spaceChars,
      });
      continue;
    }

    const start = i;
    const wordChars: CharEntry[] = [];
    while (i < endExclusive && chars[i] !== ' ' && chars[i] !== '\n') {
      wordChars.push({ ch: chars[i], idx: i });
      i++;
    }
    currentTokens.push({
      id: `wd-${start}`,
      type: 'word',
      startIdx: start,
      endIdx: i - 1,
      chars: wordChars,
    });
  }

  if (currentTokens.length > 0 || lines.length === 0) {
    lines.push({ lineIndex, tokens: currentTokens });
  }

  return lines;
}

function buildQASections(chars: string[], qaItems: QAItem[]): QASection[] {
  const sections: QASection[] = [];
  let offset = 0;

  for (let qIdx = 0; qIdx < qaItems.length; qIdx++) {
    const qa = qaItems[qIdx];
    const answerLen = qa.answer.length;
    const hasTrailingSeparator = qIdx < qaItems.length - 1;
    const endExclusive = Math.min(chars.length, offset + answerLen + (hasTrailingSeparator ? 1 : 0));

    sections.push({
      qaIndex: qIdx,
      question: qa.question,
      startIdx: offset,
      endIdx: Math.max(offset, endExclusive - 1),
      lines: tokenizeRangeIntoLines(chars, offset, endExclusive),
    });

    offset = endExclusive;
  }

  return sections;
}

function getLetterClassName(
  ch: string,
  state: CharState,
  isCurrentCursor: boolean,
  syntaxClass: string,
  recallLevel: RecallLevel,
  isFadedWord: boolean,
  isPeeking: boolean
): string {
  if (ch === '\n') {
    const color =
      state === 'correct'
        ? 'text-[var(--text-subtle)]'
        : state === 'incorrect'
          ? 'text-[var(--error)]'
          : isCurrentCursor
            ? 'text-[var(--accent)]'
            : 'text-[var(--text-subtle)]/70';
    return `inline-flex h-[28px] w-[18px] items-center justify-center align-top select-none text-[15px] leading-[28px] sm:h-[32px] sm:w-[22px] sm:text-[20px] sm:leading-[32px] ${color}`;
  }

  if (ch === ' ') {
    const style =
      state === 'incorrect'
        ? 'bg-[var(--error)]/30 shadow-[inset_0_-2px_0_var(--error)]'
        : 'text-[var(--text-untyped)]';
    return `inline-block h-[28px] leading-[28px] sm:h-[32px] sm:leading-[32px] align-top ${style}`;
  }

  if (state === 'correct') {
    const color = syntaxClass || 'text-[var(--text-primary)]';
    return `inline-block h-[28px] leading-[28px] sm:h-[32px] sm:leading-[32px] align-top ${color}`;
  }

  if (state === 'incorrect') {
    return 'inline-block h-[28px] leading-[28px] sm:h-[32px] sm:leading-[32px] align-top text-[var(--error)] shadow-[inset_0_-2px_0_var(--error)]';
  }

  // Untyped / auto letter — apply Progressive Recall effect unless peeking
  let recallClass = '';
  if (!isPeeking && state === 'untyped') {
    if (recallLevel === 'blind') {
      recallClass = 'recall-blind';
    } else if (recallLevel === 'fade' && isFadedWord) {
      recallClass = 'recall-faded';
    }
  }

  return `inline-block h-[28px] leading-[28px] sm:h-[32px] sm:leading-[32px] align-top text-[var(--text-untyped)] ${recallClass}`;
}

function computeCaretPose(
  coords: LetterRect[],
  cursor: number,
  caretStyle: CaretStyle
): CaretPose | null {
  if (coords.length === 0) return null;
  const isAtEnd = cursor >= coords.length;
  const rect = coords[Math.min(cursor, coords.length - 1)];
  if (!rect) return null;

  const letterWidth = Math.max(8, rect.width);
  const letterHeight = Math.max(18, rect.height);

  if (caretStyle === 'default') {
    const w = 3;
    const h = Math.round(letterHeight * 0.94);
    const y = rect.top + (letterHeight - h) / 2 + 1;
    const x = isAtEnd ? rect.left + letterWidth - 1.5 : rect.left - 1.5;
    return { x, y, w, h };
  }

  if (caretStyle === 'underline') {
    return {
      x: isAtEnd ? rect.left + letterWidth : rect.left,
      y: rect.top + letterHeight - 2,
      w: letterWidth,
      h: 3,
    };
  }

  return {
    x: isAtEnd ? rect.left + letterWidth : rect.left,
    y: rect.top,
    w: letterWidth,
    h: letterHeight,
  };
}

function renderLinesBlock(
  lines: TextLine[],
  charRefs: React.MutableRefObject<(HTMLSpanElement | null)[]>,
  keyPrefix = ''
) {
  return (
    <div className="flex flex-col gap-y-[12px]">
      {lines.map((line) => (
        <div key={`${keyPrefix}ln-${line.lineIndex}`} className="flex flex-wrap items-start gap-y-[12px]">
          {line.tokens.map((token) => {
            if (token.type === 'newline') {
              const { idx } = token.chars[0];
              return (
                <span key={token.id} data-word-type="newline" className="inline-flex items-center">
                  <span
                    ref={(el) => {
                      charRefs.current[idx] = el;
                    }}
                    data-letter-index={idx}
                    className={getLetterClassName('\n', 'untyped', idx === 0, '', 'full', false, false)}
                  >
                    ↵
                  </span>
                </span>
              );
            }

            if (token.type === 'space') {
              return (
                <span key={token.id} data-word-type="space" className="inline-flex items-start">
                  {token.chars.map(({ idx }) => (
                    <span
                      key={idx}
                      ref={(el) => {
                        charRefs.current[idx] = el;
                      }}
                      data-letter-index={idx}
                      className={getLetterClassName(' ', 'untyped', false, '', 'full', false, false)}
                    >
                      {'\u00A0'}
                    </span>
                  ))}
                </span>
              );
            }

            return (
              <span key={token.id} data-word-type="word" className="inline-flex items-start">
                {token.chars.map(({ ch, idx }) => (
                  <span
                    key={idx}
                    ref={(el) => {
                      charRefs.current[idx] = el;
                    }}
                    data-letter-index={idx}
                    className={getLetterClassName(ch, 'untyped', false, '', 'full', false, false)}
                  >
                    {ch}
                  </span>
                ))}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface StaticTextCanvasProps {
  lines: TextLine[];
  qaSections: QASection[] | null;
  charRefs: React.MutableRefObject<(HTMLSpanElement | null)[]>;
}

const StaticTextCanvas = React.memo<StaticTextCanvasProps>(({ lines, qaSections, charRefs }) => {
  if (qaSections && qaSections.length > 0) {
    return (
      <div className="flex flex-col gap-y-8">
        {qaSections.map((section) => (
          <div key={`qa-sec-${section.qaIndex}`} className="flex flex-col gap-y-3.5">
            <div className="font-ui select-none rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/90 px-4 py-3">
              <div className="text-[11px] font-semibold tracking-wide text-[var(--accent)]">
                Question {section.qaIndex + 1} of {qaSections.length}
              </div>
              <p className="mt-1 text-[16px] font-medium leading-snug text-[var(--text-strong)]">
                {section.question}
              </p>
            </div>

            <div className="pl-1">
              {renderLinesBlock(section.lines, charRefs, `q${section.qaIndex}-`)}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return renderLinesBlock(lines, charRefs);
});
StaticTextCanvas.displayName = 'StaticTextCanvas';

export const TypingArena: React.FC<TypingArenaProps> = ({
  item,
  sessionKey,
  settings,
  initialDraft = null,
  onDraftChange,
  nextDsaProblemTitle,
  onStartNextDsaProblem,
  onUpdateSetting,
  onComplete,
  onRecordResultOnly,
  onRestart,
  onEditInput,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textInnerRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  const charRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const letterCoordsRef = useRef<LetterRect[]>([]);
  const cursorRef = useRef<number>(0);
  const charStatesMirrorRef = useRef<CharState[]>([]);
  const lastScrolledLineTopRef = useRef<number>(-1);

  const currentPoseRef = useRef<CaretPose | null>(null);
  const targetPoseRef = useRef<CaretPose | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [isFocused, setIsFocused] = useState(true);
  const [isPeeking, setIsPeeking] = useState(false);
  const isPeekingRef = useRef(false);
  isPeekingRef.current = isPeeking;

  // Real code execution state
  const [runLoading, setRunLoading] = useState(false);
  const [codeRunResult, setCodeRunResult] = useState<CodeRunResult | null>(null);

  // Share deck link feedback
  const [shareState, setShareState] = useState<'idle' | 'sharing' | 'copied'>('idle');

  const isCodeMode = item.mode === 'code';
  const hasExpectedOutput = isCodeMode;

  const chars = useMemo(() => Array.from(item.content), [item.content]);
  const charsRef = useRef(chars);
  charsRef.current = chars;

  const fadeMask = useMemo(() => computeFadeMask(chars), [chars]);
  const fadeMaskRef = useRef(fadeMask);
  fadeMaskRef.current = fadeMask;

  const syntaxClasses = useMemo(() => {
    if (item.mode !== 'code') return new Array<string>(chars.length).fill('');
    const map = computeSyntaxMap(item.content, item.language);
    return map.map((k) => syntaxKindToClass(k));
  }, [item.content, item.mode, item.language, chars.length]);
  const syntaxClassesRef = useRef(syntaxClasses);
  syntaxClassesRef.current = syntaxClasses;

  const qaSections = useMemo<QASection[] | null>(() => {
    if (item.mode === 'qa' && item.qaItems && item.qaItems.length > 0) {
      return buildQASections(chars, item.qaItems);
    }
    return null;
  }, [chars, item.mode, item.qaItems]);

  const lines = useMemo(
    () => (qaSections ? [] : tokenizeRangeIntoLines(chars, 0, chars.length)),
    [chars, qaSections]
  );

  const repaintAllLetters = useCallback(() => {
    const allChars = charsRef.current;
    const states = charStatesMirrorRef.current;
    const cur = cursorRef.current;
    const synEnabled = settingsRef.current.syntaxHighlighting && isCodeMode;
    const recall = settingsRef.current.recallLevel;
    const peeking = isPeekingRef.current;

    for (let i = 0; i < allChars.length; i++) {
      const el = charRefs.current[i];
      if (!el) continue;
      const st: CharState = states[i] ?? 'untyped';
      const synClass = synEnabled ? syntaxClassesRef.current[i] ?? '' : '';
      el.className = getLetterClassName(
        allChars[i],
        st,
        i === cur,
        synClass,
        recall,
        fadeMaskRef.current[i] ?? false,
        peeking
      );
    }
  }, [isCodeMode]);

  const applyPoseToDom = useCallback((pose: CaretPose) => {
    const caretEl = caretRef.current;
    if (!caretEl) return;
    caretEl.style.width = `${pose.w.toFixed(1)}px`;
    caretEl.style.height = `${pose.h.toFixed(1)}px`;
    caretEl.style.transform = `translate3d(${pose.x.toFixed(2)}px, ${pose.y.toFixed(2)}px, 0)`;
  }, []);

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const startGlideLoop = useCallback(() => {
    if (rafIdRef.current !== null) return;
    lastFrameMsRef.current = performance.now();

    const tick = (now: number) => {
      const target = targetPoseRef.current;
      const current = currentPoseRef.current;
      const lambda = SMOOTH_LAMBDA[settingsRef.current.smoothCaret];

      if (!target || !current) {
        rafIdRef.current = null;
        return;
      }

      if (lambda <= 0) {
        current.x = target.x;
        current.y = target.y;
        current.w = target.w;
        current.h = target.h;
        applyPoseToDom(current);
        rafIdRef.current = null;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMsRef.current) / 1000));
      lastFrameMsRef.current = now;

      const alpha = 1 - Math.exp(-lambda * dt);

      current.x += (target.x - current.x) * alpha;
      current.y += (target.y - current.y) * alpha;
      current.w += (target.w - current.w) * alpha;
      current.h += (target.h - current.h) * alpha;

      const done =
        Math.abs(target.x - current.x) < 0.08 &&
        Math.abs(target.y - current.y) < 0.08 &&
        Math.abs(target.w - current.w) < 0.08 &&
        Math.abs(target.h - current.h) < 0.08;

      if (done) {
        current.x = target.x;
        current.y = target.y;
        current.w = target.w;
        current.h = target.h;
        applyPoseToDom(current);
        rafIdRef.current = null;
        return;
      }

      applyPoseToDom(current);
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [applyPoseToDom]);

  const moveCaretToIndex = useCallback(
    (cursorIndex: number, animate: boolean) => {
      const pose = computeCaretPose(
        letterCoordsRef.current,
        cursorIndex,
        settingsRef.current.caretStyle
      );
      if (!pose) return;

      targetPoseRef.current = pose;

      const lambda = SMOOTH_LAMBDA[settingsRef.current.smoothCaret];
      if (!animate || lambda <= 0 || !currentPoseRef.current) {
        stopRaf();
        currentPoseRef.current = { ...pose };
        applyPoseToDom(pose);
      } else {
        startGlideLoop();
      }

      const container = scrollContainerRef.current;
      const coord =
        letterCoordsRef.current[Math.min(cursorIndex, letterCoordsRef.current.length - 1)];
      if (container && coord && coord.top !== lastScrolledLineTopRef.current) {
        const containerHeight = container.clientHeight;
        const outOfView =
          coord.top < container.scrollTop + 28 ||
          coord.top + coord.height > container.scrollTop + containerHeight - 54;
        if (outOfView) {
          lastScrolledLineTopRef.current = coord.top;
          const desiredTop = Math.max(0, coord.top - Math.floor(containerHeight * 0.35));
          container.scrollTo({
            top: desiredTop,
            behavior: animate ? 'smooth' : 'auto',
          });
        }
      }
    },
    [applyPoseToDom, startGlideLoop, stopRaf]
  );

  const measureAllLetters = useCallback(() => {
    const parentEl = textInnerRef.current;
    if (!parentEl) return;

    const parentRect = parentEl.getBoundingClientRect();
    const len = charsRef.current.length;
    const measured: LetterRect[] = new Array(len);

    for (let i = 0; i < len; i++) {
      const el = charRefs.current[i];
      if (el) {
        const r = el.getBoundingClientRect();
        measured[i] = {
          left: r.left - parentRect.left,
          top: r.top - parentRect.top,
          width: r.width,
          height: r.height,
        };
      }
    }

    letterCoordsRef.current = measured;
    moveCaretToIndex(cursorRef.current, false);
  }, [moveCaretToIndex]);

  const handleEngineStep = useCallback(
    (step: EngineStepPayload) => {
      cursorRef.current = step.cursor;
      charStatesMirrorRef.current = step.charStates;
      const allChars = charsRef.current;
      const synEnabled = settingsRef.current.syntaxHighlighting && isCodeMode;
      const recall = settingsRef.current.recallLevel;
      const peeking = isPeekingRef.current;

      if (step.isReset) {
        lastScrolledLineTopRef.current = -1;
        setCodeRunResult(null);
        setRunLoading(false);
        repaintAllLetters();
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }
        if (letterCoordsRef.current.length === allChars.length) {
          moveCaretToIndex(step.cursor, false);
        }
        return;
      }

      for (let i = 0; i < step.changedIndices.length; i++) {
        const idx = step.changedIndices[i];
        const el = charRefs.current[idx];
        if (el) {
          const synClass = synEnabled ? syntaxClassesRef.current[idx] ?? '' : '';
          el.className = getLetterClassName(
            allChars[idx],
            step.charStates[idx],
            idx === step.cursor,
            synClass,
            recall,
            fadeMaskRef.current[idx] ?? false,
            peeking
          );
        }
      }

      if (step.prevCursor < allChars.length && allChars[step.prevCursor] === '\n') {
        const prevEl = charRefs.current[step.prevCursor];
        if (prevEl) {
          prevEl.className = getLetterClassName(
            '\n',
            step.charStates[step.prevCursor],
            step.prevCursor === step.cursor,
            '',
            recall,
            false,
            peeking
          );
        }
      }
      if (step.cursor < allChars.length && allChars[step.cursor] === '\n') {
        const curEl = charRefs.current[step.cursor];
        if (curEl) {
          curEl.className = getLetterClassName(
            '\n',
            step.charStates[step.cursor],
            true,
            '',
            recall,
            false,
            peeking
          );
        }
      }

      moveCaretToIndex(step.cursor, true);
    },
    [isCodeMode, moveCaretToIndex, repaintAllLetters]
  );

  const {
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
  } = useTypingSession({
    itemId: item.id,
    text: item.content,
    mode: item.mode,
    qaItems: item.qaItems,
    hasExpectedOutput,
    sessionKey,
    settings,
    initialDraft: initialDraft && initialDraft.itemId === item.id ? initialDraft : null,
    onDraftChange,
    onStep: handleEngineStep,
    onComplete,
    onReadyToRun: onRecordResultOnly,
  });

  // Repaint styling when recallLevel, syntaxHighlighting, or peeking changes mid-session
  useEffect(() => {
    repaintAllLetters();
  }, [settings.recallLevel, settings.syntaxHighlighting, isPeeking, repaintAllLetters]);

  const activeQaNumber = useMemo(() => {
    if (!qaSections || qaSections.length === 0) return null;
    const found = qaSections.find(
      (sec) => cursorSnapshot >= sec.startIdx && cursorSnapshot <= sec.endIdx
    );
    return found ? found.qaIndex + 1 : qaSections.length;
  }, [qaSections, cursorSnapshot]);

  const focusInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    stopRaf();
    currentPoseRef.current = null;
    lastScrolledLineTopRef.current = -1;
    setCodeRunResult(null);
    setRunLoading(false);

    const rafId = window.requestAnimationFrame(() => {
      repaintAllLetters();
      measureAllLetters();
      focusInput();
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      stopRaf();
    };
  }, [item.id, sessionKey, item.content, measureAllLetters, focusInput, stopRaf, repaintAllLetters]);

  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) {
          measureAllLetters();
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [measureAllLetters]);

  useEffect(() => {
    const el = textInnerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      measureAllLetters();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureAllLetters]);

  useEffect(() => {
    moveCaretToIndex(cursorRef.current, false);
  }, [settings.caretStyle, moveCaretToIndex]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (status === 'finished' && e.key !== 'Escape') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl === inputRef.current) return;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Escape') {
        focusInput();
        handleKeyDown(e as unknown as React.KeyboardEvent);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [focusInput, handleKeyDown, status]);

  const handleRestartClick = () => {
    setCodeRunResult(null);
    setRunLoading(false);
    reset();
    onRestart();
    focusInput();
  };

  const handleCycleSmoothCaret = () => {
    const nextIdx = (SMOOTH_CYCLE.indexOf(settings.smoothCaret) + 1) % SMOOTH_CYCLE.length;
    onUpdateSetting('smoothCaret', SMOOTH_CYCLE[nextIdx]);
    focusInput();
  };

  const handleCycleCaretStyle = () => {
    const nextIdx =
      (CARET_STYLE_CYCLE.indexOf(settings.caretStyle) + 1) % CARET_STYLE_CYCLE.length;
    onUpdateSetting('caretStyle', CARET_STYLE_CYCLE[nextIdx]);
    focusInput();
  };

  const handleCycleSoundProfile = () => {
    const nextIdx =
      (SOUND_PROFILE_CYCLE.indexOf(settings.soundProfile) + 1) % SOUND_PROFILE_CYCLE.length;
    const nextProfile = SOUND_PROFILE_CYCLE[nextIdx];
    onUpdateSetting('soundProfile', nextProfile);
    if (nextProfile !== 'off') {
      playKeySound('hit', nextProfile);
    }
    focusInput();
  };

  const handleCycleRecall = () => {
    const nextIdx = (RECALL_CYCLE.indexOf(settings.recallLevel) + 1) % RECALL_CYCLE.length;
    onUpdateSetting('recallLevel', RECALL_CYCLE[nextIdx]);
    focusInput();
  };

  const handleRunCode = async () => {
    if (!readyToRun || runLoading) return;
    setRunLoading(true);
    try {
      const res = await executeTypedCode({
        code: item.content,
        language: item.language,
        expectedOutput: item.expectedOutput,
      });
      setCodeRunResult(res);
    } finally {
      setRunLoading(false);
    }
  };

  const handleShareDeck = async () => {
    if (shareState === 'sharing') return;
    setShareState('sharing');
    let shareUrl = '';
    try {
      const res = await fetch('/api/decks', {
        method: 'POST',
        headers: buildApiHeaders(),
        body: JSON.stringify({
          title: item.title,
          content: item.content,
          mode: item.mode,
          language: item.language,
          question: item.question,
          expectedOutput: item.expectedOutput,
          qaItems: item.qaItems,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { id: string };
        shareUrl = `${window.location.origin}${window.location.pathname}?deck=${encodeURIComponent(data.id)}`;
      }
    } catch {
      // Fallback below
    }

    if (!shareUrl) {
      const encoded = btoa(
        unescape(
          encodeURIComponent(
            JSON.stringify({
              title: item.title,
              content: item.content,
              mode: item.mode,
              language: item.language,
              question: item.question,
              expectedOutput: item.expectedOutput,
              qaItems: item.qaItems,
            })
          )
        )
      );
      shareUrl = `${window.location.origin}${window.location.pathname}#deck=${encoded}`;
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareState('copied');
      window.setTimeout(() => setShareState('idle'), 2200);
    } catch {
      setShareState('idle');
    }
  };

  const caretAppearanceClass =
    settings.caretStyle === 'block'
      ? 'rounded-[3px] bg-[var(--accent)]/35'
      : settings.caretStyle === 'outline'
        ? 'rounded-[3px] border-2 border-[var(--accent)] bg-transparent'
        : 'rounded-full bg-[var(--accent)]';

  const caretVisible = isFocused && status !== 'finished';
  const atEndWithErrors = hasExpectedOutput && cursorSnapshot >= chars.length && unfixedErrors > 0;

  return (
    <div className="font-ui mx-auto flex min-h-full w-full max-w-[1160px] flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6 md:px-10 md:py-7">
      {/* Top Contextual Session Bar & Live Metrics */}
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span>
                {item.mode === 'code'
                  ? item.language ?? 'Code'
                  : item.mode === 'qa'
                    ? `Exam Q&A · Question ${activeQaNumber ?? 1} of ${item.qaItems?.length ?? 1}`
                    : 'Normal Text'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{chars.length} chars</span>
              {settings.recallLevel !== 'full' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[var(--accent)]">
                    Recall: {RECALL_LABELS[settings.recallLevel]}
                  </span>
                </>
              )}
              {item.bestWpm !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-[var(--accent)]">
                    Best {Math.round(item.bestWpm)} wpm
                  </span>
                </>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-3 min-w-0">
              <h1 className="truncate text-lg font-semibold text-[var(--text-strong)]">
                {item.title}
              </h1>
              <button
                type="button"
                onClick={handleShareDeck}
                className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-strong)] whitespace-nowrap"
                title="Copy 1-click shareable study deck link"
              >
                {shareState === 'copied' ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--accent)]" />
                    <span className="text-[var(--accent)]">Link copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-3 w-3" />
                    <span>Share Deck</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Metrics Strip */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:gap-6 tabular-nums">
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">WPM</div>
              <div className="text-2xl font-semibold text-[var(--accent)] leading-tight">
                {liveMetrics.wpm}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Raw</div>
              <div className="text-2xl font-medium text-[var(--text-primary)] leading-tight">
                {liveMetrics.rawWpm}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Accuracy</div>
              <div className="text-2xl font-medium text-[var(--text-primary)] leading-tight">
                {liveMetrics.accuracy.toFixed(0)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Errors</div>
              <div
                className={`text-2xl font-medium leading-tight ${
                  liveMetrics.errors > 0 ? 'text-[var(--error)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {liveMetrics.errors}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[var(--text-muted)]">Time</div>
              <div className="text-2xl font-medium text-[var(--text-primary)] leading-tight">
                {formatDuration(liveMetrics.elapsedSec)}
              </div>
            </div>
          </div>
        </div>

        {/* Hairline progress track + real-time error / status cue */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs min-h-[20px]">
          <div className="flex flex-1 max-w-md items-center gap-3">
            <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-150 ease-out"
                style={{ width: `${liveMetrics.progress}%` }}
              />
            </div>
            <span className="tabular-nums text-[11px] text-[var(--text-muted)] whitespace-nowrap">
              {cursorSnapshot}/{chars.length} ({liveMetrics.progress}%)
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs min-h-[18px] text-right">
            {settings.recallLevel !== 'full' && (
              <button
                type="button"
                onMouseDown={() => setIsPeeking(true)}
                onMouseUp={() => {
                  setIsPeeking(false);
                  focusInput();
                }}
                onMouseLeave={() => setIsPeeking(false)}
                onTouchStart={() => setIsPeeking(true)}
                onTouchEnd={() => {
                  setIsPeeking(false);
                  focusInput();
                }}
                className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] whitespace-nowrap select-none"
              >
                <Eye className="h-3 w-3" />
                <span>Hold to Peek</span>
              </button>
            )}

            {atEndWithErrors ? (
              <span className="font-medium text-[var(--error)]">
                {unfixedErrors} {unfixedErrors === 1 ? 'wrong character' : 'wrong characters'} left — press Backspace to fix and unlock Run
              </span>
            ) : readyToRun ? (
              <span className="font-medium text-[var(--accent)]">
                All code typed correctly — click Run Code to execute
              </span>
            ) : activeErrorHint ? (
              <span className="text-[var(--error)]">
                Wrong key — expected &ldquo;{activeErrorHint.expected}&rdquo;, pressed &ldquo;
                {activeErrorHint.typed}&rdquo;
              </span>
            ) : status === 'idle' ? (
              <span className="text-[var(--text-muted)]">
                {item.mode === 'qa'
                  ? settings.recallLevel === 'blind'
                    ? 'Blind Recall active — type the answer from memory'
                    : 'Read the question and start typing the answer below'
                  : 'Start typing anywhere to begin timer'}
              </span>
            ) : (
              <span className="text-[var(--text-muted)] tabular-nums">{liveMetrics.cpm} cpm</span>
            )}
          </div>
        </div>
      </div>

      {/* Centerpiece Typing Canvas — Static Memoized DOM + 60/120fps rAF Caret */}
      <div className="relative flex flex-col gap-4">
        <input
          ref={inputRef}
          type="text"
          defaultValue=""
          onChange={(e) => {
            const val = e.target.value;
            e.target.value = '';
            if (!val) return;
            for (const ch of val) {
              handleKeyDown({
                key: ch === '\n' ? 'Enter' : ch,
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                shiftKey: false,
                preventDefault: () => {},
              } as unknown as React.KeyboardEvent);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Unidentified') return;
            handleKeyDown(e);
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="Typing test input"
          className="pointer-events-none absolute top-0 left-0 h-0 w-0 opacity-0"
        />

        <div
          onClick={focusInput}
          role="textbox"
          tabIndex={-1}
          aria-readonly="true"
          className="relative w-full cursor-text rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/55 px-4 py-4 sm:px-6 sm:py-6"
        >
          <div
            ref={scrollContainerRef}
            className={`relative max-h-[380px] overflow-y-auto pr-2 transition-opacity duration-150 ${
              !isFocused && status !== 'finished' ? 'opacity-45 blur-[1.5px]' : 'opacity-100'
            }`}
          >
            <div ref={textInnerRef} className="typing-text-spec relative select-none">
              <div
                id="caret"
                ref={caretRef}
                aria-hidden="true"
                className={`pointer-events-none absolute top-0 left-0 z-10 will-change-transform ${caretAppearanceClass} ${
                  caretVisible ? 'opacity-100' : 'opacity-0'
                } ${status === 'idle' && isFocused ? 'caret-idle' : ''}`}
              />

              <StaticTextCanvas
                key={`${item.id}-${sessionKey}`}
                lines={lines}
                qaSections={qaSections}
                charRefs={charRefs}
              />
            </div>
          </div>

          {!isFocused && status !== 'finished' && (
            <button
              type="button"
              onClick={focusInput}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-sidebar)]/40 text-center"
            >
              <span className="text-sm font-medium text-[var(--text-strong)]">
                Click here or press any key to focus typing area
              </span>
              <span className="text-xs text-[var(--text-muted)]">Progress is preserved</span>
            </button>
          )}
        </div>

        {/* Always-Visible Gated Run Code & In-Browser Execution Console in Programming Mode */}
        {isCodeMode && (
          <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <Terminal className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="font-semibold text-[var(--text-strong)]">Program Execution</span>
                <span aria-hidden="true" className="text-[var(--text-subtle)]">·</span>
                {readyToRun ? (
                  <span className="text-[var(--accent)]">
                    {codeRunResult
                      ? `${codeRunResult.runtimeLabel} (${codeRunResult.elapsedMs}ms)`
                      : 'All typing correct — click Run Code to execute in browser'}
                  </span>
                ) : atEndWithErrors ? (
                  <span className="text-[var(--error)]">
                    Fix {unfixedErrors} {unfixedErrors === 1 ? 'error' : 'errors'} to unlock Run
                  </span>
                ) : (
                  <span className="text-[var(--text-muted)]">
                    Complete all code with 0 errors to unlock real execution
                  </span>
                )}
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                {readyToRun && nextDsaProblemTitle && onStartNextDsaProblem && (
                  <button
                    type="button"
                    onClick={onStartNextDsaProblem}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)] bg-[var(--accent)]/15 px-3.5 py-2 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] whitespace-nowrap sm:min-h-[36px] sm:w-auto"
                  >
                    <span className="truncate">Next Unlocked: {nextDsaProblemTitle}</span>
                  </button>
                )}

                {readyToRun && completedResult && (
                  <button
                    type="button"
                    onClick={() => onComplete(completedResult)}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px] sm:w-auto"
                  >
                    <BarChart2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>View Analytics</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!readyToRun || runLoading}
                  onClick={handleRunCode}
                  className={`flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[36px] sm:w-auto ${
                    readyToRun
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                      : 'cursor-not-allowed bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {runLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : readyToRun ? (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>{runLoading ? 'Running...' : 'Run Code'}</span>
                </button>
              </div>
            </div>

            {codeRunResult && readyToRun && (
              <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-terminal)] px-4 py-3.5 text-[#E6E5DC]">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9B9EA4]">
                  <span>{codeRunResult.runtimeLabel}</span>
                  {codeRunResult.matchesExpected === true && (
                    <span className="font-semibold text-[#4ade80]">
                      Output matches expected result
                    </span>
                  )}
                  {codeRunResult.matchesExpected === false && (
                    <span className="font-semibold text-[#CA4754]">
                      Output differs from expected
                    </span>
                  )}
                </div>

                {codeRunResult.stdout && (
                  <pre className="font-typing text-sm leading-relaxed text-[#E6E5DC] whitespace-pre-wrap break-words">
                    {codeRunResult.stdout}
                  </pre>
                )}

                {codeRunResult.stderr && (
                  <pre className="mt-2 font-typing text-xs leading-relaxed text-[#CA4754] whitespace-pre-wrap break-words">
                    {codeRunResult.stderr}
                  </pre>
                )}

                {codeRunResult.matchesExpected === false && item.expectedOutput && (
                  <div className="mt-3 border-t border-[#2E3034] pt-2.5 text-xs">
                    <div className="text-[#8A8D93] mb-1">Expected output:</div>
                    <pre className="font-typing text-xs text-[#9B9EA4] whitespace-pre-wrap">
                      {item.expectedOutput}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Separated Programming Question Panel (Cleanly Below Code & Output, Never Hovering Above Code) */}
        {isCodeMode && item.question && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3.5">
            <div className="text-xs font-semibold text-[var(--accent)]">Problem Question</div>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text-strong)]">{item.question}</p>
          </div>
        )}
      </div>

      {/* Bottom Controls & Typing Mode Options */}
      <div className="mt-auto flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleRestartClick}
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Restart Test</span>
            <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">Esc</span>
          </button>

          <button
            type="button"
            onClick={onEditInput}
            className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] whitespace-nowrap sm:min-h-[36px] sm:border-transparent sm:bg-transparent"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit / Paste Text</span>
          </button>

          {status === 'running' && cursorSnapshot >= 5 && (
            <button
              type="button"
              onClick={finishEarly}
              className="col-span-2 flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap sm:min-h-[36px] sm:border-transparent sm:bg-transparent"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Finish &amp; View Analytics</span>
            </button>
          )}
        </div>

        {/* Advanced Logic, Recall, Syntax, Caret & Switch Sound Controls */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] sm:gap-2">
          <button
            type="button"
            onClick={handleCycleRecall}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
              settings.recallLevel !== 'full'
                ? 'font-medium text-[var(--accent)]'
                : 'hover:text-[var(--text-strong)]'
            }`}
            title="Progressive Memory Recall: Full text -> Fade 40% keywords -> Blind memory recall"
          >
            {settings.recallLevel === 'blind' ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            <span>Recall: {RECALL_LABELS[settings.recallLevel]}</span>
          </button>

          {item.mode === 'code' && (
            <button
              type="button"
              onClick={() => {
                onUpdateSetting('syntaxHighlighting', !settings.syntaxHighlighting);
                focusInput();
              }}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
                settings.syntaxHighlighting
                  ? 'text-[var(--accent)]'
                  : 'hover:text-[var(--text-strong)]'
              }`}
              title="Subtle syntax highlighting for typed code"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Syntax: {settings.syntaxHighlighting ? 'On' : 'Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCycleSmoothCaret}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
              settings.smoothCaret !== 'off'
                ? 'text-[var(--accent)]'
                : 'hover:text-[var(--text-strong)]'
            }`}
            title="Cycle smooth caret speed (Medium / Fast / Slow / Off)"
          >
            <MoveHorizontal className="h-3.5 w-3.5" />
            <span>Smooth: {SMOOTH_SPEED_LABELS[settings.smoothCaret]}</span>
          </button>

          <button
            type="button"
            onClick={handleCycleCaretStyle}
            className="flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] whitespace-nowrap"
            title="Cycle caret style (Bar / Block / Outline / Line)"
          >
            <TextCursor className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Caret: {CARET_STYLE_LABELS[settings.caretStyle]}</span>
          </button>

          {item.mode === 'code' && (
            <button
              type="button"
              onClick={() => {
                onUpdateSetting('autoIndent', !settings.autoIndent);
                focusInput();
              }}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
                settings.autoIndent
                  ? 'text-[var(--accent)]'
                  : 'hover:text-[var(--text-strong)]'
              }`}
              title="Automatically skip leading line indentation after pressing Enter in code mode"
            >
              <CornerDownLeft className="h-3.5 w-3.5" />
              <span>Auto-Indent: {settings.autoIndent ? 'On' : 'Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onUpdateSetting('stopOnError', !settings.stopOnError);
              focusInput();
            }}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
              settings.stopOnError
                ? 'text-[var(--accent)]'
                : 'hover:text-[var(--text-strong)]'
            }`}
            title="Require typing the correct letter before advancing cursor"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Stop on Error: {settings.stopOnError ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={handleCycleSoundProfile}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap ${
              settings.soundProfile !== 'off'
                ? 'text-[var(--accent)]'
                : 'hover:text-[var(--text-strong)]'
            }`}
            title="Cycle mechanical switch sound profile (Off / Thocky / Creamy / Tactile / Clicky)"
          >
            {settings.soundProfile !== 'off' ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            <span>Switch: {SOUND_LABELS[settings.soundProfile]}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
