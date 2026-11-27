import { DsaAlgorithmCategory, DsaProblem, DsaSourceRepoKey } from '../types/typing';
import { DSA_CURRICULUM_GENERATED } from './dsaCurriculum.generated';

export const DSA_ALGORITHM_CATEGORIES: DsaAlgorithmCategory[] = [
  'Arrays & Two Pointers',
  'Sorting & Binary Search',
  'Recursion & Backtracking',
  'Stacks, Queues & Linked Lists',
  'Trees & BST',
  'Graphs & Shortest Paths',
  'Dynamic Programming & Greedy',
  'Bit Manipulation & Math',
];

export const DSA_SOURCE_REPOS: Record<
  DsaSourceRepoKey,
  { label: string; ownerRepo: string; url: string; focus: string }
> = {
  priyanshu: {
    label: 'Priyanshu-Ganatra / DSA',
    ownerRepo: 'Priyanshu-Ganatra/Leetcode-Codestudio-And-DSA-problems',
    url: 'https://github.com/Priyanshu-Ganatra/Leetcode-Codestudio-And-DSA-problems/tree/main',
    focus: 'CodeStudio & LeetCode C++ Arrays, Sorting, Recursion, Trees & Bits',
  },
  shubhanshu: {
    label: 'shubhanshurav / Interview Notes',
    ownerRepo: 'shubhanshurav/Interview-Preparation-Notes',
    url: 'https://github.com/shubhanshurav/Interview-Preparation-Notes',
    focus: 'Structured DSA Sheets, Linked Lists, Stacks, DP, Graphs & OOPs',
  },
  withaarzoo: {
    label: 'withaarzoo / LeetCode Solutions',
    ownerRepo: 'withaarzoo/LeetCode-Solutions',
    url: 'https://github.com/withaarzoo/LeetCode-Solutions',
    focus: '520+ LeetCode Algorithm Solutions with Code & Explanations',
  },
  kartik: {
    label: 'KartikKarakoti / LC Daily 2026',
    ownerRepo: 'KartikKarakoti/LeetCode_Daily_Question_2026',
    url: 'https://github.com/KartikKarakoti/LeetCode_Daily_Question_2026',
    focus: '2026 Daily LeetCode Python Solutions (Trees, Bits, DP, Matrices)',
  },
  yash: {
    label: 'Yashmenaria1 / LC Daily C++',
    ownerRepo: 'Yashmenaria1/Leetcode_daily_solutions',
    url: 'https://github.com/Yashmenaria1/Leetcode_daily_solutions',
    focus: 'C++ Daily LeetCode Solutions (Trees, Graphs, DP, Subsequences)',
  },
  custom: {
    label: 'Custom DSA',
    ownerRepo: 'Custom Algorithm Track',
    url: '',
    focus: 'User-added DSA problems & algorithms',
  },
};

/**
 * Full algorithm-separated DSA curriculum generated from all 5 GitHub repositories (1,290 problems).
 * Within each algorithm category, problems unlock synchronously in strict order (1 -> 2 -> 3 ...).
 */
export const DSA_CURRICULUM: DsaProblem[] = DSA_CURRICULUM_GENERATED;
