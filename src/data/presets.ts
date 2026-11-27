import { PresetSnippet } from '../types/typing';

export const CODE_LANGUAGES = [
  'TypeScript',
  'JavaScript',
  'Python',
  'Rust',
  'Go',
  'C++',
  'Java',
  'SQL',
  'HTML/CSS',
  'Custom',
] as const;

export const PRESET_SNIPPETS: PresetSnippet[] = [
  {
    id: 'preset-js-two-sum',
    title: 'Blind 75: Two Sum (Hash Map)',
    mode: 'code',
    language: 'JavaScript',
    category: 'DSA & Algorithms',
    question:
      'Given an array of integers nums and an integer target, return the indices of the two numbers that add up to target in O(n) time.',
    content: `function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const complement = target - nums[i];
    if (seen.has(complement)) {
      return [seen.get(complement), i];
    }
    seen.set(nums[i], i);
  }
  return [];
}
console.log(twoSum([2, 7, 11, 15], 9));`,
    expectedOutput: `[0,1]`,
  },
  {
    id: 'preset-py-binary-search',
    title: 'Blind 75: Python Binary Search',
    mode: 'code',
    language: 'Python',
    category: 'DSA & Algorithms',
    question:
      'Write a Python function binary_search(nums, target) that returns the index of target in a sorted list, or -1 if not found.',
    content: `def binary_search(nums: list[int], target: int) -> int:
    left, right = 0, len(nums) - 1
    while left <= right:
        mid = left + (right - left) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1

print(binary_search([2, 5, 8, 12, 16, 23], 12))`,
    expectedOutput: `3`,
  },
  {
    id: 'preset-ts-sliding-window',
    title: 'Blind 75: Longest Unique Substring',
    mode: 'code',
    language: 'TypeScript',
    category: 'DSA & Algorithms',
    question:
      'Find the length of the longest substring without repeating characters using a sliding window and Set in O(n) time.',
    content: `function lengthOfLongestSubstring(s: string): number {
  const seen = new Set<string>();
  let left = 0;
  let best = 0;
  for (let right = 0; right < s.length; right++) {
    while (seen.has(s[right])) {
      seen.delete(s[left]);
      left++;
    }
    seen.add(s[right]);
    best = Math.max(best, right - left + 1);
  }
  return best;
}
console.log(lengthOfLongestSubstring("abcabcbb"));`,
    expectedOutput: `3`,
  },
  {
    id: 'preset-rust-result',
    title: 'Rust Word Frequency Map',
    mode: 'code',
    language: 'Rust',
    category: 'DSA & Algorithms',
    question:
      'Write a Rust function count_words that splits a string by whitespace and returns a HashMap of lowercase word frequencies.',
    content: `use std::collections::HashMap;

fn count_words(input: &str) -> HashMap<String, usize> {
    let mut counts = HashMap::new();
    for word in input.split_whitespace() {
        let key = word.to_lowercase();
        *counts.entry(key).or_insert(0) += 1;
    }
    counts
}`,
    expectedOutput: `{"rust": 2, "fast": 1, "safe": 1}`,
  },
  {
    id: 'preset-sql-window-rank',
    title: 'SQL Interview: Top Salaries per Dept',
    mode: 'code',
    language: 'SQL',
    category: 'SQL & Backend',
    question:
      'Write a SQL query using DENSE_RANK() window function to find the top 3 highest earners in every department.',
    content: `WITH ranked_salaries AS (
  SELECT
    department_id,
    employee_name,
    salary,
    DENSE_RANK() OVER (
      PARTITION BY department_id
      ORDER BY salary DESC
    ) AS salary_rank
  FROM employees
)
SELECT department_id, employee_name, salary
FROM ranked_salaries
WHERE salary_rank <= 3;`,
    expectedOutput: `Engineering | Maya Lin | 195000
Engineering | Alex Ray | 184000
Product     | Sara Kim | 172000`,
  },
  {
    id: 'preset-sql-cohort',
    title: 'SQL Interview: 7-Day Active Retention',
    mode: 'code',
    language: 'SQL',
    category: 'SQL & Backend',
    question:
      'Calculate weekly returning users by joining user signups with event logs occurring 7 days after signup.',
    content: `SELECT
  DATE_TRUNC('week', u.created_at) AS cohort_week,
  COUNT(DISTINCT u.user_id) AS signups,
  COUNT(DISTINCT e.user_id) AS retained_d7
FROM users u
LEFT JOIN events e
  ON e.user_id = u.user_id
  AND e.occurred_at BETWEEN u.created_at + INTERVAL '6 days'
                        AND u.created_at + INTERVAL '8 days'
GROUP BY 1
ORDER BY 1 DESC;`,
    expectedOutput: `2026-11-16 | 1420 | 618
2026-11-09 | 1295 | 541`,
  },
  {
    id: 'preset-qa-cs-exam',
    title: 'Operating Systems & DBMS Exam Prep',
    mode: 'qa',
    category: 'Exam Q&A',
    qaItems: [
      {
        id: 'qa-os-1',
        question: 'What is a deadlock in an operating system, and what are its four necessary conditions?',
        answer:
          'A deadlock occurs when two or more processes wait indefinitely for resources held by each other. The four Coffman conditions are mutual exclusion, hold and wait, no preemption, and circular wait.',
      },
      {
        id: 'qa-os-2',
        question: 'Explain the ACID properties of a database transaction.',
        answer:
          'ACID stands for Atomicity, Consistency, Isolation, and Durability. Together they ensure transactions complete fully or roll back cleanly while keeping database state valid across concurrent operations and crashes.',
      },
      {
        id: 'qa-os-3',
        question: 'What is the difference between a process and a thread?',
        answer:
          'A process is an independent program in execution with its own isolated memory space, whereas a thread is a lightweight execution unit inside a process that shares heap memory and file descriptors with sibling threads.',
      },
    ],
    content:
      'A deadlock occurs when two or more processes wait indefinitely for resources held by each other. The four Coffman conditions are mutual exclusion, hold and wait, no preemption, and circular wait.\nACID stands for Atomicity, Consistency, Isolation, and Durability. Together they ensure transactions complete fully or roll back cleanly while keeping database state valid across concurrent operations and crashes.\nA process is an independent program in execution with its own isolated memory space, whereas a thread is a lightweight execution unit inside a process that shares heap memory and file descriptors with sibling threads.',
  },
  {
    id: 'preset-qa-system-design',
    title: 'System Design Interview Flashcards',
    mode: 'qa',
    category: 'System Design',
    qaItems: [
      {
        id: 'qa-sd-1',
        question: 'When should you choose a write-through cache versus a write-back cache?',
        answer:
          'Write-through updates the cache and database synchronously for strong consistency at higher write latency, while write-back acknowledges writes in cache first and flushes asynchronously for high write throughput.',
      },
      {
        id: 'qa-sd-2',
        question: 'How does consistent hashing reduce key movement when scaling distributed caches?',
        answer:
          'Consistent hashing maps both servers and keys onto a virtual hash ring so adding or removing a node only remaps a small fraction of adjacent keys instead of rehashing the entire keyspace.',
      },
      {
        id: 'qa-sd-3',
        question: 'What problem does a token bucket rate limiter solve?',
        answer:
          'A token bucket enforces an average request rate while still allowing short controlled bursts up to the bucket capacity, protecting downstream services from sudden traffic spikes.',
      },
    ],
    content:
      'Write-through updates the cache and database synchronously for strong consistency at higher write latency, while write-back acknowledges writes in cache first and flushes asynchronously for high write throughput.\nConsistent hashing maps both servers and keys onto a virtual hash ring so adding or removing a node only remaps a small fraction of adjacent keys instead of rehashing the entire keyspace.\nA token bucket enforces an average request rate while still allowing short controlled bursts up to the bucket capacity, protecting downstream services from sudden traffic spikes.',
  },
  {
    id: 'preset-qa-oop-exam',
    title: 'OOP & Networking Viva Questions',
    mode: 'qa',
    category: 'Exam Q&A',
    qaItems: [
      {
        id: 'qa-oop-1',
        question: 'How does polymorphism work in object-oriented programming?',
        answer:
          'Polymorphism lets objects of different subclasses respond to the same method call in their own specialized way, enabling cleaner and more extensible code through shared interfaces.',
      },
      {
        id: 'qa-oop-2',
        question: 'What is the main difference between TCP and UDP?',
        answer:
          'TCP is connection-oriented and guarantees ordered, reliable packet delivery using acknowledgments, while UDP is connectionless and prioritizes lower latency without delivery guarantees.',
      },
    ],
    content:
      'Polymorphism lets objects of different subclasses respond to the same method call in their own specialized way, enabling cleaner and more extensible code through shared interfaces.\nTCP is connection-oriented and guarantees ordered, reliable packet delivery using acknowledgments, while UDP is connectionless and prioritizes lower latency without delivery guarantees.',
  },
  {
    id: 'preset-text-craft',
    title: 'Deliberate Practice & Rhythm',
    mode: 'text',
    category: 'Prose',
    content: `Typing fluency is rarely built by rushing through mistakes. True speed emerges when your fingers learn clean, repeatable patterns and maintain steady rhythm from the first word to the last. Focus on accuracy first, relax your shoulders, and let consistent pacing carry your words per minute higher with every session.`,
  },
  {
    id: 'preset-text-systems',
    title: 'Designing Simple Software',
    mode: 'text',
    category: 'Prose',
    content: `Simplicity is a prerequisite for reliability. Good tools stay out of the way while giving you exact feedback the moment something drifts off course. Whether you are writing a short function or drafting clear documentation, precision in every keystroke compounds over thousands of hours.`,
  },
];
