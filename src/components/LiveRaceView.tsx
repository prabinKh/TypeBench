import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  Swords,
  Timer,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { PRESET_SNIPPETS } from '../data/presets';
import { EngineStepPayload, useTypingSession } from '../hooks/useTypingSession';
import {
  CharState,
  HistoryItem,
  RaceRoomState,
  TypingResult,
  TypingSettings,
} from '../types/typing';

interface LiveRaceViewProps {
  history: HistoryItem[];
  settings: TypingSettings;
  defaultPlayerName: string;
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
}

export const LiveRaceView: React.FC<LiveRaceViewProps> = ({
  history,
  settings,
  defaultPlayerName,
  initialRoomCode,
  onClearInitialRoomCode,
}) => {
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);
  const [room, setRoom] = useState<RaceRoomState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [playerName, setPlayerName] = useState(defaultPlayerName || 'Racer');
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const [joinCode, setJoinCode] = useState(initialRoomCode ?? '');
  const [selectedSnippetId, setSelectedSnippetId] = useState<string>(
    history[0]?.id ?? PRESET_SNIPPETS[0].id
  );
  const [showPrivateControls, setShowPrivateControls] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [raceSessionKey, setRaceSessionKey] = useState(1);

  // Live typing DOM refs inside race
  const inputRef = useRef<HTMLInputElement>(null);
  const charRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const lastSentAtRef = useRef<number>(0);

  const selectableSnippets = useMemo(() => {
    const items: {
      id: string;
      title: string;
      content: string;
      mode: 'code' | 'text' | 'qa';
      language?: string;
      question?: string;
    }[] = [];
    for (const h of history.slice(0, 10)) {
      items.push({
        id: h.id,
        title: h.title,
        content: h.content,
        mode: h.mode,
        language: h.language,
        question: h.question,
      });
    }
    for (const p of PRESET_SNIPPETS) {
      if (!items.some((x) => x.title === p.title)) {
        items.push({
          id: p.id,
          title: p.title,
          content: p.content,
          mode: p.mode,
          language: p.language,
          question: p.question,
        });
      }
    }
    return items;
  }, [history]);

  // Connect WebSocket to /ws/race and AUTOMATICALLY join a public room (10s auto-start countdown)
  useEffect(() => {
    let closedByCleanup = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/race`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (closedByCleanup) return;
      setWsConnected(true);
      setErrorMsg(null);
      const safeName = (playerNameRef.current || 'Racer').trim() || 'Racer';

      if (initialRoomCode && initialRoomCode.trim().length > 0) {
        ws.send(
          JSON.stringify({
            type: 'join',
            roomCode: initialRoomCode.trim().toUpperCase(),
            playerName: safeName,
          })
        );
        onClearInitialRoomCode?.();
      } else {
        // Automatically join an open public race room or create one with a 10-second countdown
        ws.send(
          JSON.stringify({
            type: 'quick_join',
            playerName: safeName,
          })
        );
      }
    };

    ws.onmessage = (ev) => {
      if (closedByCleanup) return;
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type: string;
          clientId?: string;
          room?: RaceRoomState;
          message?: string;
        };
        if (msg.type === 'welcome' && msg.clientId) {
          setClientId(msg.clientId);
        } else if (msg.type === 'room:state' && msg.room) {
          setErrorMsg(null);
          setRoom((prev) => {
            if (prev?.status !== 'running' && msg.room?.status === 'running') {
              setRaceSessionKey((k) => k + 1);
            }
            if (prev?.roomCode !== msg.room?.roomCode) {
              setRaceSessionKey((k) => k + 1);
            }
            return msg.room ?? null;
          });
        } else if (msg.type === 'error' && msg.message) {
          setErrorMsg(msg.message);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (!closedByCleanup) {
        setWsConnected(false);
      }
    };

    ws.onerror = () => {
      if (!closedByCleanup) {
        setErrorMsg('Unable to connect to multiplayer race server.');
      }
    };

    return () => {
      closedByCleanup = true;
      ws.close();
      wsRef.current = null;
    };
  }, [initialRoomCode, onClearInitialRoomCode]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const handleQuickJoinNext = () => {
    setErrorMsg(null);
    setShowPrivateControls(false);
    sendWs({
      type: 'quick_join',
      playerName: playerName.trim() || 'Racer',
    });
  };

  const handleCreatePrivateRoom = () => {
    const chosen =
      selectableSnippets.find((s) => s.id === selectedSnippetId) ?? selectableSnippets[0];
    if (!chosen) return;
    setErrorMsg(null);
    setShowPrivateControls(false);
    sendWs({
      type: 'create',
      playerName: playerName.trim() || 'Racer',
      snippet: chosen,
    });
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setErrorMsg(null);
    setShowPrivateControls(false);
    sendWs({
      type: 'join',
      roomCode: joinCode.trim().toUpperCase(),
      playerName: playerName.trim() || 'Racer',
    });
  };

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?race=${encodeURIComponent(room.roomCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const me = useMemo(
    () => room?.participants.find((p) => p.id === clientId) ?? null,
    [room, clientId]
  );

  const raceChars = useMemo(() => Array.from(room?.snippet.content ?? ''), [room?.snippet.content]);

  const paintCharClass = (ch: string, st: CharState, isCur: boolean): string => {
    const curRing = isCur ? 'bg-[var(--accent)]/30 text-[var(--text-strong)]' : '';
    if (ch === '\n') {
      return `inline-block px-0.5 text-sm ${
        st === 'incorrect' ? 'text-[var(--error)]' : 'text-[var(--text-subtle)]'
      } ${curRing}`;
    }
    if (st === 'correct') return `text-[var(--text-strong)] ${curRing}`;
    if (st === 'incorrect') return `text-[var(--error)] underline ${curRing}`;
    return `text-[var(--text-untyped)] ${curRing}`;
  };

  const handleRaceStep = useCallback(
    (step: EngineStepPayload) => {
      if (step.isReset) {
        for (let i = 0; i < raceChars.length; i++) {
          const el = charRefs.current[i];
          if (el) el.className = paintCharClass(raceChars[i], 'untyped', i === 0);
        }
        return;
      }
      for (const idx of step.changedIndices) {
        const el = charRefs.current[idx];
        if (el) {
          el.className = paintCharClass(raceChars[idx], step.charStates[idx], idx === step.cursor);
        }
      }
      const prevEl = charRefs.current[step.prevCursor];
      if (prevEl) {
        prevEl.className = paintCharClass(
          raceChars[step.prevCursor],
          step.charStates[step.prevCursor],
          step.prevCursor === step.cursor
        );
      }
      const curEl = charRefs.current[step.cursor];
      if (curEl) {
        curEl.className = paintCharClass(raceChars[step.cursor], step.charStates[step.cursor], true);
      }
    },
    [raceChars]
  );

  const handleProgressTick = useCallback(
    (progress: number, wpm: number, accuracy: number) => {
      if (room?.status !== 'running') return;
      const now = performance.now();
      if (now - lastSentAtRef.current < 160) return;
      lastSentAtRef.current = now;
      sendWs({ type: 'progress', progress, wpm, accuracy });
    },
    [room?.status, sendWs]
  );

  const handleRaceComplete = useCallback(
    (res: TypingResult) => {
      sendWs({
        type: 'finish',
        wpm: Math.round(res.wpm),
        accuracy: Math.round(res.accuracy),
      });
    },
    [sendWs]
  );

  const { liveMetrics, handleKeyDown } = useTypingSession({
    text: room?.snippet.content ?? '',
    mode: room?.snippet.mode ?? 'code',
    sessionKey: raceSessionKey,
    settings,
    onStep: handleRaceStep,
    onComplete: handleRaceComplete,
    onProgressTick: handleProgressTick,
  });

  // Focus typing input automatically when race transitions to running
  useEffect(() => {
    if (room?.status === 'running') {
      inputRef.current?.focus();
    }
  }, [room?.status]);

  // Mobile keyboard fallback: Android/iOS virtual keyboards send characters via onChange when keydown is Unidentified
  const handleMobileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    e.target.value = '';
    if (!val || room?.status !== 'running' || me?.finished) return;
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
  };

  const sortedParticipants = useMemo(() => {
    if (!room) return [];
    return [...room.participants].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress || b.wpm - a.wpm;
    });
  }, [room]);

  // Connecting / Auto-joining state (brief millisecond transition)
  if (!room) {
    return (
      <div className="font-ui mx-auto flex w-full max-w-[920px] flex-col items-center justify-center gap-4 px-4 py-20 text-center sm:px-6">
        {errorMsg ? (
          <div className="max-w-md space-y-3 rounded-xl border border-[var(--error)]/40 bg-[var(--bg-surface)] p-6">
            <p className="text-sm font-medium text-[var(--error)]">{errorMsg}</p>
            <button
              type="button"
              onClick={handleQuickJoinNext}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)]"
            >
              Retry Auto-Join
            </button>
          </div>
        ) : (
          <>
            <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-[var(--text-strong)]">
                Joining Live Race Room...
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Matching you into an active room with a 10-second start countdown.
              </p>
            </div>
          </>
        )}
      </div>
    );
  }

  const countdownProgressPct =
    room.status === 'countdown' ? Math.max(0, Math.min(100, (room.countdownSec / 10) * 100)) : 0;

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1060px] flex-col gap-5 px-4 py-5 sm:gap-6 sm:px-6 sm:py-7 md:px-10">
      {/* Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="font-semibold text-[var(--accent)]">
              {room.isPublic ? 'Auto-Match Room' : 'Private Room'} {room.roomCode}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {room.participants.length} {room.participants.length === 1 ? 'racer' : 'racers'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{room.snippet.language ?? room.snippet.mode.toUpperCase()}</span>
          </div>
          <h1 className="mt-0.5 truncate text-lg font-semibold text-[var(--text-strong)] sm:text-xl">
            {room.snippet.title}
          </h1>
        </div>

        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleCopyInvite}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[38px]"
          >
            {copiedInvite ? (
              <>
                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>Invite Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>Invite Link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowPrivateControls((v) => !v)}
            className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[38px] ${
              showPrivateControls
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0" />
            <span>Custom / Join</span>
          </button>

          {room.status === 'finished' && (
            <button
              type="button"
              onClick={handleQuickJoinNext}
              className="col-span-2 flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[38px]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Next Auto-Match</span>
            </button>
          )}

          {me?.isHost && room.status === 'waiting' && (
            <button
              type="button"
              onClick={() => sendWs({ type: 'start' })}
              className="col-span-2 flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[38px]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Start Race</span>
            </button>
          )}

          {me?.isHost && room.status === 'running' && (
            <button
              type="button"
              onClick={() => sendWs({ type: 'reset' })}
              className="col-span-2 flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] whitespace-nowrap sm:min-h-[38px]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[var(--error)]/40 bg-[var(--error)]/10 px-4 py-2.5 text-xs font-medium text-[var(--error)]">
          {errorMsg}
        </div>
      )}

      {/* Optional Private Room / Custom Snippet / Join by Code Drawer */}
      {showPrivateControls && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-strong)]">
                Private Room or Custom Race
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Change your racer name, create a private room with your own snippet, or enter a room code.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPrivateControls(false)}
              aria-label="Close room controls"
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-muted)]">
                Racer Name
              </label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={24}
                placeholder="Your display name"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-strong)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                disabled={!wsConnected}
                onClick={handleQuickJoinNext}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Find New Auto-Match</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-muted)]">
                Host Private Snippet
              </label>
              <select
                value={selectedSnippetId}
                onChange={(e) => setSelectedSnippetId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              >
                {selectableSnippets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.language ?? s.mode.toUpperCase()})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!wsConnected}
                onClick={handleCreatePrivateRoom}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-40"
              >
                <Swords className="h-3.5 w-3.5" />
                <span>Create Private Room</span>
              </button>
            </div>

            <form onSubmit={handleJoinRoom} className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-muted)]">
                Join by Room Code
              </label>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="e.g. K7M2QX"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 font-typing text-xs tracking-widest text-[var(--text-strong)] uppercase outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!wsConnected || joinCode.trim().length < 4}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-strong)] hover:border-[var(--accent)] disabled:opacity-40"
              >
                <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Join Room</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Prominent 10-Second Automatic Start Countdown Banner */}
      {room.status === 'countdown' && (
        <div className="rounded-xl border border-[var(--accent)]/60 bg-[var(--bg-surface)] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-xl font-bold text-[var(--accent-fg)] tabular-nums">
                {room.countdownSec}
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-strong)]">
                  <Timer className="h-4 w-4 text-[var(--accent)]" />
                  <span>
                    Race starting automatically in {room.countdownSec}s
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {room.participants.length >= 2
                    ? `${room.participants.length} racers connected — everyone starts together when the timer hits 0.`
                    : 'Waiting 10 seconds for another racer to auto-join — race starts automatically when the timer ends.'}
                </p>
              </div>
            </div>

            {me?.isHost && room.countdownSec > 3 && (
              <button
                type="button"
                onClick={() => sendWs({ type: 'start' })}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/60 bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] whitespace-nowrap sm:min-h-[38px] sm:w-auto"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Start in 3s</span>
              </button>
            )}
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-700 ease-linear"
              style={{ width: `${countdownProgressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Live Racer Progress Lanes / Podium */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)]">
          <span className="flex items-center gap-1.5 text-[var(--text-strong)]">
            <Trophy className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>
              {room.status === 'finished'
                ? 'Final Podium'
                : room.status === 'running'
                  ? 'Live Race Standings'
                  : 'Racers at Starting Line'}
            </span>
          </span>
          {room.status === 'countdown' && (
            <span className="font-bold text-[var(--accent)] tabular-nums">
              Auto-start in {room.countdownSec}s
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          {sortedParticipants.map((p, idx) => (
            <div key={p.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 shrink-0 font-semibold text-[var(--text-muted)]">
                    #{idx + 1}
                  </span>
                  <span
                    className={`truncate font-semibold ${
                      p.id === clientId ? 'text-[var(--accent)]' : 'text-[var(--text-strong)]'
                    }`}
                  >
                    {p.name}
                    {p.id === clientId ? ' (You)' : ''}
                  </span>
                  {p.isHost && <Crown className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                </div>

                <div className="flex shrink-0 items-center gap-3 text-[var(--text-muted)] sm:gap-4">
                  <span className="font-semibold text-[var(--text-strong)]">{p.wpm} WPM</span>
                  <span className="hidden sm:inline">{p.accuracy}%</span>
                  <span>
                    {p.finished && p.finishTimeMs
                      ? `${(p.finishTimeMs / 1000).toFixed(1)}s`
                      : `${p.progress}%`}
                  </span>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${p.progress}%`,
                    backgroundColor: p.id === clientId ? 'var(--accent)' : 'var(--text-muted)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Race Typing Canvas */}
      <div
        onClick={() => room.status === 'running' && inputRef.current?.focus()}
        className="relative rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 sm:p-6 cursor-text"
      >
        <input
          ref={inputRef}
          type="text"
          defaultValue=""
          onChange={handleMobileInputChange}
          onKeyDown={(e) => {
            if (room.status !== 'running' || me?.finished) return;
            if (e.key === 'Unidentified') return;
            handleKeyDown(e);
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="Live race typing input"
          className="pointer-events-none absolute top-0 left-0 h-0 w-0 opacity-0"
        />

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
          <span>
            {room.status === 'waiting'
              ? 'Waiting for a second racer to join or host to start...'
              : room.status === 'countdown'
                ? `Hands on keyboard — typing unlocks in ${room.countdownSec}s...`
                : me?.finished
                  ? 'You finished! Waiting for other racers...'
                  : 'Race live — tap here and type the code below as fast and cleanly as possible'}
          </span>
          {room.status === 'running' && (
            <span className="font-semibold text-[var(--accent)]">
              {liveMetrics.wpm} WPM · {liveMetrics.accuracy.toFixed(0)}%
            </span>
          )}
        </div>

        <div className="font-typing max-h-[300px] overflow-y-auto text-[18px] leading-[28px] sm:text-[22px] sm:leading-[34px] whitespace-pre-wrap break-words select-none">
          {raceChars.map((ch, idx) => (
            <span
              key={`${raceSessionKey}-${idx}`}
              ref={(el) => {
                charRefs.current[idx] = el;
              }}
              className={paintCharClass(ch, 'untyped', idx === 0)}
            >
              {ch === '\n' ? '↵\n' : ch}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
