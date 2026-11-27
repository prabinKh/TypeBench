export type InputMode = 'code' | 'text' | 'qa';

export type CodeLanguage =
  | 'TypeScript'
  | 'JavaScript'
  | 'Python'
  | 'Rust'
  | 'Go'
  | 'C++'
  | 'Java'
  | 'SQL'
  | 'HTML/CSS'
  | 'Custom';

export type CharState = 'untyped' | 'correct' | 'incorrect' | 'auto';

export type RecallLevel = 'full' | 'fade' | 'blind';

export type ThemeId = 'serika' | 'nord' | 'tokyo' | 'paper';

export type SoundProfile = 'off' | 'thocky' | 'creamy' | 'tactile' | 'clicky';

export type SrsStage = 'new' | 'learning' | 'review' | 'mastered';

export interface QAItem {
  id: string;
  question: string;
  answer: string;
}

export interface QAResultSummary {
  question: string;
  answer: string;
  accuracy: number;
  errors: number;
  correctChars: number;
  totalChars: number;
}

export interface SecondSample {
  second: number;
  wpm: number;
  raw: number;
  errors: number;
  burstWpm: number;
}

export interface KeystrokeLog {
  index: number;
  expected: string;
  typed: string;
  isCorrect: boolean;
  timestampMs: number;
  latencyMs: number;
}

export interface CharErrorBreakdown {
  char: string;
  displayLabel: string;
  misses: number;
  attempts: number;
  accuracy: number;
  avgLatencyMs: number;
  commonMistake: string | null;
}

export interface CharStats {
  correct: number;
  incorrect: number;
  corrected: number;
  missed: number;
  totalKeystrokes: number;
  correctKeystrokes: number;
  incorrectKeystrokes: number;
  backspaces: number;
}

export interface TypingResult {
  id: string;
  completedAt: number;
  wpm: number;
  rawWpm: number;
  cpm: number;
  accuracy: number;
  netAccuracy: number;
  consistency: number;
  durationSec: number;
  charStats: CharStats;
  avgLatencyMs: number;
  fastestLatencyMs: number;
  slowestLatencyMs: number;
  samples: SecondSample[];
  weakKeys: CharErrorBreakdown[];
  finalCharStates: CharState[];
  finalTypedChars: string[];
  qaBreakdown?: QAResultSummary[];
  recallLevel?: RecallLevel;
}

export interface HistoryItem {
  id: string;
  title: string;
  content: string;
  mode: InputMode;
  language?: CodeLanguage;
  question?: string;
  expectedOutput?: string;
  qaItems?: QAItem[];
  createdAt: number;
  lastPracticedAt: number;
  attempts: number;
  bestWpm: number | null;
  bestAccuracy: number | null;
  lastResult: TypingResult | null;
  recentResults: TypingResult[];
  // Spaced Repetition (SRS) scheduling
  srsIntervalDays?: number;
  srsNextReviewAt?: number;
  srsStage?: SrsStage;
  srsStreak?: number;
  sourceTag?: string;
  // Linked DSA curriculum problem for synchronous sequential unlocking
  dsaProblemId?: string;
  dsaCategory?: DsaAlgorithmCategory;
}

export type DsaAlgorithmCategory = string;

export type DsaSourceRepoKey =
  | 'priyanshu'
  | 'shubhanshu'
  | 'withaarzoo'
  | 'kartik'
  | 'yash'
  | 'custom';

export interface DsaProblem {
  id: string;
  order: number;
  category: DsaAlgorithmCategory;
  title: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  language: CodeLanguage;
  sourceRepo: DsaSourceRepoKey;
  sourceRepoName: string;
  sourceFile: string;
  question: string;
  code: string;
  expectedOutput: string;
  answerExplanation: string;
  timeComplexity: string;
  spaceComplexity: string;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  createdAt: number;
  completedDsaIds: string[];
}

export interface DailyPracticeLog {
  date: string; // YYYY-MM-DD
  sessions: number;
  totalSeconds: number;
  avgWpm: number;
  bestWpm: number;
  avgAccuracy: number;
}

export interface UserProfile {
  displayName: string;
  dailyGoalSessions: number;
  plan: 'free' | 'pro';
  dailyLogs: Record<string, DailyPracticeLog>;
  sessionHistory: {
    timestamp: number;
    wpm: number;
    accuracy: number;
    mode: InputMode;
    durationSec: number;
    title: string;
  }[];
}

export type SmoothCaretSpeed = 'off' | 'fast' | 'medium' | 'slow';

export type CaretStyle = 'default' | 'block' | 'outline' | 'underline';

export interface TypingSettings {
  autoIndent: boolean;
  stopOnError: boolean;
  soundEnabled: boolean;
  soundProfile: SoundProfile;
  showLiveMetrics: boolean;
  smoothCaret: SmoothCaretSpeed;
  caretStyle: CaretStyle;
  theme: ThemeId;
  syntaxHighlighting: boolean;
  recallLevel: RecallLevel;
}

export interface LiveMetrics {
  wpm: number;
  rawWpm: number;
  cpm: number;
  accuracy: number;
  elapsedSec: number;
  errors: number;
  progress: number;
  typedCount: number;
  totalCount: number;
}

export interface PresetSnippet {
  id: string;
  title: string;
  mode: InputMode;
  language?: CodeLanguage;
  category?: 'DSA & Algorithms' | 'SQL & Backend' | 'Exam Q&A' | 'System Design' | 'Prose';
  question?: string;
  expectedOutput?: string;
  qaItems?: QAItem[];
  content: string;
}

export interface RaceParticipant {
  id: string;
  name: string;
  progress: number;
  wpm: number;
  accuracy: number;
  finished: boolean;
  finishTimeMs: number | null;
  isHost: boolean;
}

export interface RaceRoomState {
  roomCode: string;
  isPublic?: boolean;
  status: 'waiting' | 'countdown' | 'running' | 'finished';
  countdownSec: number;
  startedAt: number | null;
  snippet: {
    title: string;
    content: string;
    mode: InputMode;
    language?: CodeLanguage;
    question?: string;
    qaItems?: QAItem[];
  };
  participants: RaceParticipant[];
}
