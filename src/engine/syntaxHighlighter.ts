import { CodeLanguage } from '../types/typing';

export type SyntaxTokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'number'
  | 'comment'
  | 'type'
  | 'operator';

const KEYWORDS = new Set([
  'function',
  'return',
  'const',
  'let',
  'var',
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'break',
  'continue',
  'export',
  'import',
  'from',
  'default',
  'class',
  'extends',
  'new',
  'async',
  'await',
  'try',
  'catch',
  'finally',
  'throw',
  'typeof',
  'instanceof',
  'interface',
  'type',
  'enum',
  'public',
  'private',
  'protected',
  'readonly',
  'def',
  'elif',
  'pass',
  'lambda',
  'with',
  'as',
  'in',
  'not',
  'and',
  'or',
  'None',
  'True',
  'False',
  'true',
  'false',
  'null',
  'undefined',
  'fn',
  'mut',
  'pub',
  'use',
  'struct',
  'impl',
  'match',
  'loop',
  'mod',
  'func',
  'package',
  'chan',
  'go',
  'defer',
  'range',
  'select',
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'LEFT',
  'INNER',
  'GROUP',
  'BY',
  'ORDER',
  'HAVING',
  'LIMIT',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'AS',
  'ON',
  'AND',
  'OR',
  'DESC',
  'ASC',
  'WITH',
  'OVER',
  'PARTITION',
  'int',
  'void',
  'bool',
  'auto',
  'static',
  'final',
  'include',
  'namespace',
  'using',
]);

const BUILTIN_TYPES = new Set([
  'string',
  'number',
  'boolean',
  'unknown',
  'any',
  'never',
  'Promise',
  'Record',
  'Array',
  'Map',
  'Set',
  'HashMap',
  'Vec',
  'Option',
  'Result',
  'String',
  'usize',
  'i32',
  'i64',
  'f64',
  'str',
  'list',
  'dict',
  'tuple',
  'set',
  'float',
  'ReturnType',
  'Parameters',
]);

/**
 * Computes a per-character syntax token kind array once when code loads.
 * Zero runtime overhead during typing!
 */
export function computeSyntaxMap(code: string, language?: CodeLanguage): SyntaxTokenKind[] {
  const len = code.length;
  const map = new Array<SyntaxTokenKind>(len).fill('plain');
  let i = 0;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // Line comments: // or # (Python) or -- (SQL)
    if (
      (ch === '/' && next === '/') ||
      (ch === '#' && (language === 'Python' || !language)) ||
      (ch === '-' && next === '-' && language === 'SQL')
    ) {
      while (i < len && code[i] !== '\n') {
        map[i] = 'comment';
        i++;
      }
      continue;
    }

    // Block comments /* ... */
    if (ch === '/' && next === '*') {
      map[i] = 'comment';
      map[i + 1] = 'comment';
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        map[i] = 'comment';
        i++;
      }
      if (i < len) {
        map[i] = 'comment';
        if (i + 1 < len) map[i + 1] = 'comment';
        i += 2;
      }
      continue;
    }

    // Strings: ', ", `
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      map[i] = 'string';
      i++;
      while (i < len && code[i] !== quote && code[i] !== '\n') {
        map[i] = 'string';
        if (code[i] === '\\' && i + 1 < len) {
          map[i + 1] = 'string';
          i += 2;
          continue;
        }
        i++;
      }
      if (i < len && code[i] === quote) {
        map[i] = 'string';
        i++;
      }
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_$]/.test(code[i - 1]))) {
      while (i < len && /[0-9._xXa-fA-F]/.test(code[i])) {
        map[i] = 'number';
        i++;
      }
      continue;
    }

    // Identifiers & keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      while (i < len && /[a-zA-Z0-9_$]/.test(code[i])) {
        i++;
      }
      const word = code.slice(start, i);
      let kind: SyntaxTokenKind = 'plain';
      if (KEYWORDS.has(word)) {
        kind = 'keyword';
      } else if (BUILTIN_TYPES.has(word) || /^[A-Z][a-zA-Z0-9]+$/.test(word)) {
        kind = 'type';
      }
      if (kind !== 'plain') {
        for (let k = start; k < i; k++) map[k] = kind;
      }
      continue;
    }

    // Operators
    if (/[=<>!+\-*/%&|^?:]/.test(ch)) {
      map[i] = 'operator';
      i++;
      continue;
    }

    i++;
  }

  return map;
}

export function syntaxKindToClass(kind: SyntaxTokenKind | undefined): string {
  switch (kind) {
    case 'keyword':
      return 'tok-keyword';
    case 'string':
      return 'tok-string';
    case 'number':
      return 'tok-number';
    case 'comment':
      return 'tok-comment';
    case 'type':
      return 'tok-type';
    case 'operator':
      return 'tok-operator';
    default:
      return '';
  }
}
