import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  FolderPlus,
  Lock,
  Play,
  Plus,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { DSA_ALGORITHM_CATEGORIES } from '../data/dsaCurriculum';
import {
  CodeLanguage,
  DsaAlgorithmCategory,
  DsaProblem,
} from '../types/typing';

interface DsaSectionViewProps {
  problems: DsaProblem[];
  customCategories: string[];
  completedDsaIds: string[];
  initialCategory?: string | null;
  initialPage?: number;
  onBrowseStateChange?: (category: string, page: number) => void;
  onStartDsaProblem: (problem: DsaProblem, stepNumber?: number) => void;
  onAddCustomProblem: (problem: DsaProblem) => void;
  onDeleteCustomProblem: (id: string) => void;
  onAddCustomCategory: (name: string) => string;
  onDeleteCustomCategory: (name: string) => void;
}

interface IndexedDsaProblem {
  problem: DsaProblem;
  stepNumber: number;
  isCompleted: boolean;
  isUnlocked: boolean;
}

const PAGE_SIZE = 20;

const LANGUAGES: CodeLanguage[] = [
  'C++',
  'Python',
  'JavaScript',
  'TypeScript',
  'Java',
  'Go',
  'Rust',
  'SQL',
  'Custom',
];

export const DsaSectionView: React.FC<DsaSectionViewProps> = ({
  problems,
  customCategories,
  completedDsaIds,
  initialCategory = null,
  initialPage = 1,
  onBrowseStateChange,
  onStartDsaProblem,
  onAddCustomProblem,
  onDeleteCustomProblem,
  onAddCustomCategory,
  onDeleteCustomCategory,
}) => {
  const allCategories = useMemo<DsaAlgorithmCategory[]>(() => {
    const merged = [...DSA_ALGORITHM_CATEGORIES];
    for (const c of customCategories) {
      if (!merged.some((existing) => existing.toLowerCase() === c.toLowerCase())) {
        merged.push(c);
      }
    }
    return merged;
  }, [customCategories]);

  const builtInCategorySet = useMemo(
    () => new Set(DSA_ALGORITHM_CATEGORIES.map((c) => c.toLowerCase())),
    []
  );

  const [activeCategory, setActiveCategory] = useState<DsaAlgorithmCategory>(
    initialCategory && allCategories.includes(initialCategory)
      ? initialCategory
      : DSA_ALGORITHM_CATEGORIES[0]
  );
  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);

  // Search, filter & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<'All' | 'Easy' | 'Medium' | 'Hard'>('All');
  const [languageFilter, setLanguageFilter] = useState<'All' | CodeLanguage>('All');
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage || 1));

  useEffect(() => {
    if (initialCategory && allCategories.includes(initialCategory)) {
      setActiveCategory(initialCategory);
      setProbCategory(initialCategory);
    }
    if (initialPage && initialPage >= 1) {
      setCurrentPage(initialPage);
    }
  }, [initialCategory, initialPage, allCategories]);

  // Add Algorithm inline form state
  const [showAddAlgorithm, setShowAddAlgorithm] = useState(false);
  const [newAlgoName, setNewAlgoName] = useState('');
  const [algoError, setAlgoError] = useState<string | null>(null);

  // Add Problem inline form state
  const [showAddProblem, setShowAddProblem] = useState(false);
  const [probCategory, setProbCategory] = useState<DsaAlgorithmCategory>(DSA_ALGORITHM_CATEGORIES[0]);
  const [probTitle, setProbTitle] = useState('');
  const [probDifficulty, setProbDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [probLanguage, setProbLanguage] = useState<CodeLanguage>('C++');
  const [probQuestion, setProbQuestion] = useState('');
  const [probCode, setProbCode] = useState('');
  const [probExpectedOutput, setProbExpectedOutput] = useState('');
  const [probApproach, setProbApproach] = useState('');
  const [probTime, setProbTime] = useState('O(n)');
  const [probSpace, setProbSpace] = useState('O(1)');
  const [probError, setProbError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const completedSet = useMemo(() => new Set(completedDsaIds), [completedDsaIds]);

  // Ensure activeCategory stays valid if a custom category was deleted
  const resolvedActiveCategory = allCategories.includes(activeCategory)
    ? activeCategory
    : allCategories[0] ?? DSA_ALGORITHM_CATEGORIES[0];

  const categoryStats = useMemo(() => {
    const map = new Map<DsaAlgorithmCategory, { total: number; done: number }>();
    for (const cat of allCategories) {
      map.set(cat, { total: 0, done: 0 });
    }
    for (const p of problems) {
      const entry = map.get(p.category);
      if (entry) {
        entry.total += 1;
        if (completedSet.has(p.id)) entry.done += 1;
      }
    }
    return map;
  }, [allCategories, problems, completedSet]);

  // Strict synchronous sequential unlock on the FULL sorted category track BEFORE filtering/pagination
  const indexedActiveProblems = useMemo<IndexedDsaProblem[]>(() => {
    const sorted = problems
      .filter((p) => p.category === resolvedActiveCategory)
      .sort((a, b) => a.order - b.order);

    return sorted.map((problem, index) => {
      const isCompleted = completedSet.has(problem.id);
      const prevProblem = index > 0 ? sorted[index - 1] : null;
      const isUnlocked =
        index === 0 || (prevProblem !== null && completedSet.has(prevProblem.id));
      return {
        problem,
        stepNumber: index + 1,
        isCompleted,
        isUnlocked,
      };
    });
  }, [problems, resolvedActiveCategory, completedSet]);

  const nextUnlockedItem = useMemo<IndexedDsaProblem | null>(
    () =>
      indexedActiveProblems.find((item) => item.isUnlocked && !item.isCompleted) ??
      indexedActiveProblems[indexedActiveProblems.length - 1] ??
      null,
    [indexedActiveProblems]
  );

  const filteredProblems = useMemo<IndexedDsaProblem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return indexedActiveProblems.filter(({ problem, stepNumber }) => {
      if (difficultyFilter !== 'All' && problem.difficulty !== difficultyFilter) {
        return false;
      }
      if (languageFilter !== 'All' && problem.language !== languageFilter) {
        return false;
      }
      if (!q) return true;
      return (
        problem.title.toLowerCase().includes(q) ||
        problem.question.toLowerCase().includes(q) ||
        problem.language.toLowerCase().includes(q) ||
        `step ${stepNumber}`.includes(q)
      );
    });
  }, [indexedActiveProblems, searchQuery, difficultyFilter, languageFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProblems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const pagedProblems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProblems.slice(start, start + PAGE_SIZE);
  }, [filteredProblems, safePage]);

  const totalCompleted = useMemo(
    () => problems.filter((p) => completedSet.has(p.id)).length,
    [problems, completedSet]
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 || difficultyFilter !== 'All' || languageFilter !== 'All';

  const handleSelectCategory = (category: DsaAlgorithmCategory) => {
    setActiveCategory(category);
    setProbCategory(category);
    setCurrentPage(1);
    setExpandedAnswerId(null);
    onBrowseStateChange?.(category, 1);
  };

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    onBrowseStateChange?.(resolvedActiveCategory, nextPage);
  };

  const handleJumpToActiveStep = () => {
    if (!nextUnlockedItem) return;
    setSearchQuery('');
    setDifficultyFilter('All');
    setLanguageFilter('All');
    const targetPage = Math.floor((nextUnlockedItem.stepNumber - 1) / PAGE_SIZE) + 1;
    setCurrentPage(targetPage);
    onBrowseStateChange?.(resolvedActiveCategory, targetPage);
  };

  const handleOpenAddAlgorithm = () => {
    setShowAddAlgorithm((prev) => !prev);
    setShowAddProblem(false);
    setAlgoError(null);
  };

  const handleOpenAddProblem = (categoryOverride?: DsaAlgorithmCategory) => {
    setProbCategory(categoryOverride ?? resolvedActiveCategory);
    setShowAddProblem((prev) => (categoryOverride ? true : !prev));
    setShowAddAlgorithm(false);
    setProbError(null);
  };

  const handleCreateAlgorithm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newAlgoName.trim();
    if (!trimmed) {
      setAlgoError('Please enter an algorithm name.');
      return;
    }
    if (allCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setAlgoError('That algorithm category already exists.');
      return;
    }
    const created = onAddCustomCategory(trimmed);
    if (created) {
      setActiveCategory(created);
      setProbCategory(created);
      setCurrentPage(1);
      setNewAlgoName('');
      setAlgoError(null);
      setShowAddAlgorithm(false);
      setStatusNotice(`Created algorithm "${created}". Add your first problem to start its sequence.`);
    }
  };

  const handleCreateProblem = (e: React.FormEvent) => {
    e.preventDefault();
    const title = probTitle.trim();
    const code = probCode.replace(/\r\n/g, '\n').trim();
    const question = probQuestion.trim();

    if (!title) {
      setProbError('Please enter a problem title.');
      return;
    }
    if (!code) {
      setProbError('Please paste the solution code to practice.');
      return;
    }

    const targetCat = allCategories.includes(probCategory)
      ? probCategory
      : resolvedActiveCategory;
    const existingInCat = problems.filter((p) => p.category === targetCat);
    const maxOrder = existingInCat.reduce((acc, p) => Math.max(acc, p.order), 0);

    const newProblem: DsaProblem = {
      id: `dsa_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      order: maxOrder + 1,
      category: targetCat,
      title,
      difficulty: probDifficulty,
      language: probLanguage,
      sourceRepo: 'custom',
      sourceRepoName: 'Custom Algorithm',
      sourceFile: title,
      question: question || `Implement ${title} cleanly with 0 errors.`,
      code,
      expectedOutput: probExpectedOutput.trim() || 'Verified output.',
      answerExplanation:
        probApproach.trim() || 'Custom problem added to your algorithm sequence.',
      timeComplexity: probTime.trim() || 'O(n)',
      spaceComplexity: probSpace.trim() || 'O(1)',
    };

    onAddCustomProblem(newProblem);
    setActiveCategory(targetCat);
    setSearchQuery('');
    setDifficultyFilter('All');
    setLanguageFilter('All');
    setCurrentPage(Math.ceil((existingInCat.length + 1) / PAGE_SIZE));

    // Reset composer fields
    setProbTitle('');
    setProbQuestion('');
    setProbCode('');
    setProbExpectedOutput('');
    setProbApproach('');
    setProbTime('O(n)');
    setProbSpace('O(1)');
    setProbError(null);
    setShowAddProblem(false);
    setStatusNotice(`Added "${newProblem.title}" to ${targetCat} (Step #${existingInCat.length + 1}).`);
  };

  const rangeStart = filteredProblems.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * PAGE_SIZE, filteredProblems.length);

  return (
    <div className="font-ui mx-auto flex w-full max-w-[1160px] flex-col gap-5 px-4 py-5 sm:gap-6 sm:px-6 sm:py-7 md:px-10">
      {/* Header: Title + Progress + Add Algorithm & Add Problem Actions */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent)]">
            <Code2 className="h-4 w-4" />
            <span>Synchronous Algorithm Curriculum</span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-strong)] sm:text-2xl">
            DSA Questions by Algorithm
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
            Complete each problem with 0 errors to unlock the next problem in sequence. Add your own algorithms and problems anytime.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
          <div className="text-left tabular-nums sm:mr-2 sm:text-right">
            <div className="text-[11px] text-[var(--text-muted)]">Curriculum Progress</div>
            <div className="text-base font-bold text-[var(--accent)] sm:text-lg">
              {totalCompleted} / {problems.length} Solved
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={handleOpenAddAlgorithm}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[38px] ${
                showAddAlgorithm
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]'
              }`}
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0" />
              <span>Add Algorithm</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenAddProblem()}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[38px] ${
                showAddProblem
                  ? 'border border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--accent)]'
                  : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
              }`}
            >
              <Plus className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />
              <span>Add Problem</span>
            </button>
          </div>
        </div>
      </div>

      {/* Status Notice Banner */}
      {statusNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--accent)]/40 bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-strong)]">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notice"
            className="text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Inline Add Algorithm Composer */}
      {showAddAlgorithm && (
        <form
          onSubmit={handleCreateAlgorithm}
          className="rounded-xl border border-[var(--accent)]/50 bg-[var(--bg-elevated)] p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-strong)]">
                Add New Algorithm Category
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Create a new algorithm track (e.g., Sliding Window, Tries, Segment Trees, Disjoint Set) with its own sequential lock.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddAlgorithm(false)}
              aria-label="Close add algorithm form"
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              type="text"
              value={newAlgoName}
              onChange={(e) => {
                setNewAlgoName(e.target.value);
                setAlgoError(null);
              }}
              placeholder="Algorithm name (e.g. Sliding Window & Prefix Sum)"
              autoFocus
              className="min-h-[42px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[38px] sm:min-w-[240px] sm:flex-1"
            />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[38px]"
              >
                Create Algorithm
              </button>
              <button
                type="button"
                onClick={() => setShowAddAlgorithm(false)}
                className="min-h-[42px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] whitespace-nowrap sm:min-h-[38px]"
              >
                Cancel
              </button>
            </div>
          </div>

          {algoError && <p className="text-xs font-medium text-[var(--error)]">{algoError}</p>}
        </form>
      )}

      {/* Inline Add DSA Problem Composer */}
      {showAddProblem && (
        <form
          onSubmit={handleCreateProblem}
          className="rounded-xl border border-[var(--accent)]/50 bg-[var(--bg-elevated)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-strong)]">
                Add DSA Problem to Algorithm Track
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                The problem will be appended to the selected algorithm&apos;s synchronous sequence with its question, code, and output.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddProblem(false)}
              aria-label="Close add problem form"
              className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                Problem Title *
              </label>
              <input
                type="text"
                value={probTitle}
                onChange={(e) => {
                  setProbTitle(e.target.value);
                  setProbError(null);
                }}
                placeholder="e.g. 76. Minimum Window Substring"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                Algorithm Track
              </label>
              <select
                value={probCategory}
                onChange={(e) => setProbCategory(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                {allCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Difficulty
                </label>
                <select
                  value={probDifficulty}
                  onChange={(e) =>
                    setProbDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')
                  }
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Language
                </label>
                <select
                  value={probLanguage}
                  onChange={(e) => setProbLanguage(e.target.value as CodeLanguage)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
              Question / Problem Statement
            </label>
            <textarea
              rows={2}
              value={probQuestion}
              onChange={(e) => setProbQuestion(e.target.value)}
              placeholder="Describe the problem statement and constraints..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
              Solution Code *
            </label>
            <textarea
              rows={6}
              value={probCode}
              onChange={(e) => {
                setProbCode(e.target.value);
                setProbError(null);
              }}
              spellCheck={false}
              placeholder="Paste the solution code you want to practice typing..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-terminal)] px-3 py-2 font-typing text-xs text-[#E6E5DC] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                Expected Output (shown after 0-error run)
              </label>
              <textarea
                rows={2}
                value={probExpectedOutput}
                onChange={(e) => setProbExpectedOutput(e.target.value)}
                placeholder="Input: ... -> Output: ..."
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-typing text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Approach / Explanation
                </label>
                <input
                  type="text"
                  value={probApproach}
                  onChange={(e) => setProbApproach(e.target.value)}
                  placeholder="Key intuition or algorithm invariant..."
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={probTime}
                  onChange={(e) => setProbTime(e.target.value)}
                  placeholder="Time: O(n)"
                  aria-label="Time complexity"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <input
                  type="text"
                  value={probSpace}
                  onChange={(e) => setProbSpace(e.target.value)}
                  placeholder="Space: O(1)"
                  aria-label="Space complexity"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {probError && <p className="text-xs font-medium text-[var(--error)]">{probError}</p>}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => setShowAddProblem(false)}
              className="min-h-[44px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] sm:min-h-[38px] sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] w-full rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] sm:min-h-[38px] sm:w-auto"
            >
              Save Problem to Sequence
            </button>
          </div>
        </form>
      )}

      {/* Algorithm-Separated Layout: Horizontal scroll on mobile/tablet, Left Rail on Desktop */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr] lg:gap-6">
        {/* Algorithm Tracks Selector */}
        <aside aria-label="Algorithm Categories" className="min-w-0 space-y-2">
          <div className="flex items-center justify-between px-1 pb-0.5 lg:px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Algorithms ({allCategories.length})
            </span>
            <button
              type="button"
              onClick={handleOpenAddAlgorithm}
              title="Add new algorithm track"
              className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
            >
              <Plus className="h-3 w-3" />
              <span>New</span>
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar lg:flex-col lg:overflow-visible lg:pb-0">
            {allCategories.map((category) => {
              const st = categoryStats.get(category) ?? { total: 0, done: 0 };
              const isSelected = category === resolvedActiveCategory;
              const allDone = st.total > 0 && st.done === st.total;
              const isCustomCat = !builtInCategorySet.has(category.toLowerCase());

              return (
                <div key={category} className="group relative flex shrink-0 items-center lg:w-full">
                  <button
                    type="button"
                    onClick={() => handleSelectCategory(category)}
                    className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap lg:px-3.5 lg:py-2.5 ${
                      isCustomCat ? 'pr-9' : ''
                    } ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--text-strong)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] lg:border-transparent lg:bg-transparent'
                    }`}
                  >
                    <span className="truncate">{category}</span>
                    <span
                      className={`shrink-0 tabular-nums text-[11px] font-semibold ${
                        allDone
                          ? 'text-[var(--success)]'
                          : isSelected
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {st.done}/{st.total}
                    </span>
                  </button>

                  {isCustomCat && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteCustomCategory(category);
                        if (resolvedActiveCategory === category) {
                          setActiveCategory(DSA_ALGORITHM_CATEGORIES[0]);
                        }
                      }}
                      title={`Delete custom algorithm "${category}"`}
                      aria-label={`Delete ${category}`}
                      className="absolute right-1.5 flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] opacity-100 transition-opacity hover:bg-[var(--bg-elevated)] hover:text-[var(--error)] lg:opacity-0 lg:group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Synchronous Sequential Problem Track */}
        <div className="min-w-0 space-y-4">
          {/* Track Header + Instant Continue Current Unlocked Step */}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[var(--text-strong)]">
                {resolvedActiveCategory}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Sequential lock active — finish each step with 0 errors to unlock the next problem.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
              <span className="text-xs font-medium text-[var(--accent)] tabular-nums">
                {categoryStats.get(resolvedActiveCategory)?.done ?? 0} of{' '}
                {indexedActiveProblems.length} completed
              </span>

              {nextUnlockedItem && !nextUnlockedItem.isCompleted && (
                <button
                  type="button"
                  onClick={() => onStartDsaProblem(nextUnlockedItem.problem)}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] whitespace-nowrap sm:min-h-[36px]"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span>Start Step {nextUnlockedItem.stepNumber}</span>
                </button>
              )}
            </div>
          </div>

          {/* Search & Filter Controls */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
            <div className="relative col-span-2 sm:min-w-[200px] sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search title, question, or step..."
                className="min-h-[40px] w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[36px]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter by difficulty"
              value={difficultyFilter}
              onChange={(e) => {
                setDifficultyFilter(e.target.value as 'All' | 'Easy' | 'Medium' | 'Hard');
                setCurrentPage(1);
              }}
              className="min-h-[40px] w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[36px] sm:w-auto"
            >
              <option value="All">All Difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>

            <select
              aria-label="Filter by language"
              value={languageFilter}
              onChange={(e) => {
                setLanguageFilter(e.target.value as 'All' | CodeLanguage);
                setCurrentPage(1);
              }}
              className="min-h-[40px] w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none sm:min-h-[36px] sm:w-auto"
            >
              <option value="All">All Languages</option>
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            {nextUnlockedItem && (
              <button
                type="button"
                onClick={handleJumpToActiveStep}
                className="col-span-2 flex min-h-[40px] w-full items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[36px] sm:w-auto"
              >
                Jump to Step {nextUnlockedItem.stepNumber}
              </button>
            )}
          </div>

          {/* Count & Top Pagination Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums">
            <div>
              Showing{' '}
              <span className="font-medium text-[var(--text-strong)]">
                {rangeStart}–{rangeEnd}
              </span>{' '}
              of{' '}
              <span className="font-medium text-[var(--text-strong)]">
                {filteredProblems.length}
              </span>{' '}
              {hasActiveFilters ? 'matching problems' : 'problems'}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDifficultyFilter('All');
                    setLanguageFilter('All');
                    setCurrentPage(1);
                  }}
                  className="ml-2 text-[var(--accent)] hover:underline"
                >
                  Reset filters
                </button>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                  className="flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
                <span className="px-2 text-xs font-medium text-[var(--text-strong)]">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
                  className="flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Problem Cards */}
          {pagedProblems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-10 text-center">
              <p className="text-xs text-[var(--text-muted)]">
                {indexedActiveProblems.length === 0
                  ? `No problems in "${resolvedActiveCategory}" yet.`
                  : `No problems match your current filters in ${resolvedActiveCategory}.`}
              </p>
              {indexedActiveProblems.length === 0 && (
                <button
                  type="button"
                  onClick={() => handleOpenAddProblem(resolvedActiveCategory)}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add First Problem to {resolvedActiveCategory}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {pagedProblems.map(({ problem: prob, stepNumber, isCompleted, isUnlocked }) => {
                const showAnswer = expandedAnswerId === prob.id;
                const isCustomProblem = prob.sourceRepo === 'custom';

                return (
                  <div
                    key={prob.id}
                    className={`rounded-xl border p-5 transition-colors ${
                      isCompleted
                        ? 'border-[var(--success)]/45 bg-[var(--bg-surface)]'
                        : isUnlocked
                          ? 'border-[var(--accent)]/60 bg-[var(--bg-surface)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 opacity-70'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span className="font-semibold text-[var(--accent)] tabular-nums">
                            Step {stepNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{prob.difficulty}</span>
                          <span aria-hidden="true">·</span>
                          <span>{prob.language}</span>
                          {isCustomProblem && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--accent)]">Custom</span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {isCompleted ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" />
                          ) : isUnlocked ? (
                            <Unlock className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          ) : (
                            <Lock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                          )}
                          <h3 className="text-base font-semibold text-[var(--text-strong)]">
                            {prob.title}
                          </h3>
                        </div>

                        <p className="line-clamp-3 text-xs leading-relaxed text-[var(--text-primary)]">
                          {prob.question}
                        </p>
                      </div>

                      <div className="flex w-full shrink-0 flex-col items-stretch gap-2 sm:w-auto sm:items-end">
                        <div className="flex w-full items-center gap-2 sm:w-auto">
                          {isUnlocked ? (
                            <button
                              type="button"
                              onClick={() => onStartDsaProblem(prob, stepNumber)}
                              className={`flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[38px] sm:flex-none ${
                                isCompleted
                                  ? 'border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-strong)] hover:border-[var(--accent)]'
                                  : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                              }`}
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                              <span>{isCompleted ? 'Practice Again' : 'Solve & Type Code'}</span>
                            </button>
                          ) : (
                            <div className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap sm:min-h-[38px] sm:flex-none">
                              <Lock className="h-3.5 w-3.5 shrink-0" />
                              <span>Complete Step {stepNumber - 1} to Unlock</span>
                            </div>
                          )}

                          {isCustomProblem && (
                            <button
                              type="button"
                              onClick={() => onDeleteCustomProblem(prob.id)}
                              title="Delete custom problem"
                              aria-label={`Delete ${prob.title}`}
                              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)] transition-colors hover:border-[var(--error)] hover:text-[var(--error)] sm:h-[38px] sm:w-[38px]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {isCompleted && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAnswerId(showAnswer ? null : prob.id)
                            }
                            className="py-1 text-left text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap sm:text-right sm:text-[11px]"
                          >
                            {showAnswer ? 'Hide Answer & Complexity' : 'View Answer & Complexity'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Completed Problem Answer / Output & Complexity Breakdown */}
                    {isCompleted && showAnswer && (
                      <div className="mt-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-3.5 text-xs">
                        <div className="flex flex-wrap items-center gap-4 text-[var(--text-muted)] tabular-nums">
                          <span>
                            Time:{' '}
                            <strong className="text-[var(--text-strong)]">
                              {prob.timeComplexity}
                            </strong>
                          </span>
                          <span>
                            Space:{' '}
                            <strong className="text-[var(--text-strong)]">
                              {prob.spaceComplexity}
                            </strong>
                          </span>
                        </div>
                        <p className="leading-relaxed text-[var(--text-primary)]">
                          <strong className="text-[var(--accent)]">Approach: </strong>
                          {prob.answerExplanation}
                        </p>
                        <pre className="rounded-lg bg-[var(--bg-terminal)] px-3.5 py-2.5 font-typing text-xs text-[#E6E5DC] whitespace-pre-wrap">
                          {prob.expectedOutput}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Pagination Bar */}
          {totalPages > 1 && (
            <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 text-xs text-[var(--text-muted)] tabular-nums sm:flex-row sm:items-center sm:justify-between">
              <span className="text-center sm:text-left">
                Page {safePage} of {totalPages} ({filteredProblems.length} problems)
              </span>
              <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => handlePageChange(1)}
                  className="flex min-h-[38px] items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-[32px]"
                >
                  First
                </button>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => handlePageChange(Math.max(1, safePage - 1))}
                  className="flex min-h-[38px] items-center justify-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-[32px]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => handlePageChange(Math.min(totalPages, safePage + 1))}
                  className="flex min-h-[38px] items-center justify-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-[32px]"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => handlePageChange(totalPages)}
                  className="flex min-h-[38px] items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-40 sm:min-h-[32px]"
                >
                  Last
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
