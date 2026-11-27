import React, { useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  BookOpen,
  ClipboardPaste,
  Code2,
  FileJson,
  FileUp,
  Github,
  ListPlus,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { buildApiHeaders } from '../engine/apiClient';
import { CODE_LANGUAGES, PRESET_SNIPPETS } from '../data/presets';
import {
  normalizeInputText,
  parseBulkQA,
  parseQAJson,
  serializeQAToBulkText,
  serializeQAToJson,
} from '../engine/typingMetrics';
import { SnippetPayload } from '../hooks/useTypingHistory';
import { CodeLanguage, InputMode, QAItem } from '../types/typing';

const SAMPLE_QA_JSON = JSON.stringify(
  [
    {
      id: 1,
      question: 'What is WebRTC SFU?',
      answer:
        'WebRTC SFU stands for Selective Forwarding Unit. It is a server-based architecture that receives audio and video streams from participants and selectively forwards them to other participants without mixing the media.',
    },
    {
      id: 2,
      question: 'What is the main purpose of an SFU server?',
      answer:
        'The main purpose of an SFU server is to manage multiple audio and video streams efficiently by forwarding media streams to the required participants.',
    },
    {
      id: 3,
      question: 'What is the difference between SFU and MCU?',
      answer:
        'An SFU forwards individual audio and video streams without mixing them, whereas an MCU receives multiple streams, combines or mixes them, and sends the processed output to participants.',
    },
  ],
  null,
  2
);

interface CustomInputPanelProps {
  initialMode?: InputMode;
  initialLanguage?: CodeLanguage;
  initialTitle?: string;
  initialContent?: string;
  initialQuestion?: string;
  initialExpectedOutput?: string;
  initialQaItems?: QAItem[];
  canCancel: boolean;
  onCancel: () => void;
  onStart: (payload: SnippetPayload) => void;
}

export const CustomInputPanel: React.FC<CustomInputPanelProps> = ({
  initialMode = 'code',
  initialLanguage = 'JavaScript',
  initialTitle = '',
  initialContent = '',
  initialQuestion = '',
  initialExpectedOutput = '',
  initialQaItems,
  canCancel,
  onCancel,
  onStart,
}) => {
  const [mode, setMode] = useState<InputMode>(initialMode);
  const [language, setLanguage] = useState<CodeLanguage>(initialLanguage);
  const [title, setTitle] = useState(initialTitle);
  const [rawContent, setRawContent] = useState(initialContent);
  const [codeQuestion, setCodeQuestion] = useState(initialQuestion);
  const [expectedOutput, setExpectedOutput] = useState(initialExpectedOutput);

  // Exam Q&A state
  const [qaInputStyle, setQaInputStyle] = useState<'bulk' | 'cards' | 'json'>(
    initialQaItems && initialQaItems.length > 0 ? 'cards' : 'bulk'
  );
  const [qaBulkText, setQaBulkText] = useState<string>(() =>
    initialQaItems && initialQaItems.length > 0 ? serializeQAToBulkText(initialQaItems) : ''
  );
  const [qaJsonText, setQaJsonText] = useState<string>(() =>
    initialQaItems && initialQaItems.length > 0 ? serializeQAToJson(initialQaItems) : ''
  );
  const [qaCards, setQaCards] = useState<QAItem[]>(() =>
    initialQaItems && initialQaItems.length > 0
      ? initialQaItems
      : [
          { id: 'qa_init_1', question: '', answer: '' },
          { id: 'qa_init_2', question: '', answer: '' },
        ]
  );

  const [normalizeSmart, setNormalizeSmart] = useState(true);
  const [tabSize, setTabSize] = useState<2 | 4>(2);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  // One-Click Study Note / PDF AI Import state
  const [showNoteImporter, setShowNoteImporter] = useState(false);
  const [rawStudyNotes, setRawStudyNotes] = useState('');
  const [extractingNotes, setExtractingNotes] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  // GitHub URL Import state
  const [githubUrl, setGithubUrl] = useState('');
  const [importingGithub, setImportingGithub] = useState(false);

  const normalizedPreview = useMemo(
    () =>
      normalizeInputText(rawContent, mode === 'code' ? 'code' : 'text', {
        normalizeSmartChars: normalizeSmart,
        tabSize,
        trimTrailingSpaces: true,
      }),
    [rawContent, mode, normalizeSmart, tabSize]
  );

  const qaJsonParsed = useMemo(
    () => parseQAJson(qaJsonText, normalizeSmart),
    [qaJsonText, normalizeSmart]
  );

  const resolvedQaItems = useMemo<QAItem[]>(() => {
    if (mode !== 'qa') return [];
    if (qaInputStyle === 'bulk') {
      return parseBulkQA(qaBulkText, normalizeSmart);
    }
    if (qaInputStyle === 'json') {
      return qaJsonParsed.items;
    }
    return qaCards
      .map((card, idx) => ({
        id: card.id || `qa_${idx}`,
        question: normalizeInputText(card.question, 'text', { normalizeSmartChars: normalizeSmart }),
        answer: normalizeInputText(card.answer, 'text', { normalizeSmartChars: normalizeSmart }),
      }))
      .filter((c) => c.question.length > 0 && c.answer.length > 0);
  }, [mode, qaInputStyle, qaBulkText, qaJsonParsed.items, qaCards, normalizeSmart]);

  const stats = useMemo(() => {
    if (mode === 'qa') {
      const combined = resolvedQaItems.map((q) => q.answer).join('\n');
      const chars = combined.length;
      const words = combined ? combined.trim().split(/\s+/).length : 0;
      return { chars, words, lines: resolvedQaItems.length };
    }
    const chars = normalizedPreview.length;
    const words = normalizedPreview ? normalizedPreview.trim().split(/\s+/).length : 0;
    const lines = normalizedPreview ? normalizedPreview.split('\n').length : 0;
    return { chars, words, lines };
  }, [mode, normalizedPreview, resolvedQaItems]);

  const filteredPresets = useMemo(
    () => PRESET_SNIPPETS.filter((p) => p.mode === mode).slice(0, 4),
    [mode]
  );

  const canSubmit =
    mode === 'qa' ? resolvedQaItems.length > 0 : normalizedPreview.length >= 2;

  const getCurrentValidQaItems = (): QAItem[] => {
    if (qaInputStyle === 'bulk') {
      return parseBulkQA(qaBulkText, normalizeSmart);
    }
    if (qaInputStyle === 'json') {
      return qaJsonParsed.items;
    }
    return qaCards.filter((c) => c.question.trim() || c.answer.trim());
  };

  const handleSwitchQaStyle = (next: 'bulk' | 'cards' | 'json') => {
    if (next === qaInputStyle) return;
    const currentItems = getCurrentValidQaItems();
    if (currentItems.length > 0) {
      if (next === 'cards') {
        setQaCards(currentItems);
      } else if (next === 'bulk') {
        setQaBulkText(serializeQAToBulkText(currentItems));
      } else if (next === 'json') {
        setQaJsonText(serializeQAToJson(currentItems));
      }
    }
    setQaInputStyle(next);
  };

  const applyImportedQaJson = (
    rawText: string,
    options?: { targetStyle?: 'cards' | 'json'; fileName?: string }
  ): boolean => {
    const parsed = parseQAJson(rawText, normalizeSmart);
    setImportError(null);
    setImportSuccess(null);

    setMode('qa');
    setQaJsonText(rawText);

    if (parsed.items.length > 0) {
      setQaCards(parsed.items);
      setQaBulkText(serializeQAToBulkText(parsed.items));
      setQaInputStyle(options?.targetStyle ?? 'json');
      if (options?.fileName && !title.trim()) {
        const cleanTitle = options.fileName.replace(/\.json$/i, '').replace(/[_-]+/g, ' ').trim();
        if (cleanTitle) setTitle(cleanTitle);
      }
      setImportSuccess(
        `Loaded ${parsed.items.length} ${parsed.items.length === 1 ? 'question & answer' : 'questions & answers'} from JSON.`
      );
      return true;
    }

    setQaInputStyle('json');
    setImportError(parsed.error ?? 'Could not parse JSON Q&A format.');
    return false;
  };

  const handleJsonFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    targetStyle: 'cards' | 'json' = 'json'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 4 * 1024 * 1024) {
      setImportError('JSON file must be under 4MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      applyImportedQaJson(text, { targetStyle, fileName: file.name });
    };
    reader.readAsText(file);
  };

  const handlePasteFromClipboard = async (forceJson = false) => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        if (mode === 'qa') {
          const trimmed = clipText.trim();
          const looksLikeJson =
            forceJson ||
            qaInputStyle === 'json' ||
            trimmed.startsWith('[') ||
            trimmed.startsWith('{') ||
            trimmed.startsWith('```');

          if (looksLikeJson) {
            const parsed = parseQAJson(clipText, normalizeSmart);
            setQaJsonText(clipText);
            if (parsed.items.length > 0) {
              setQaCards(parsed.items);
              setQaBulkText(serializeQAToBulkText(parsed.items));
              if (qaInputStyle === 'cards' && !forceJson) {
                setQaInputStyle('cards');
              } else {
                setQaInputStyle('json');
              }
              setPasteNotice(`Imported ${parsed.items.length} Q&As from JSON`);
            } else {
              setQaInputStyle('json');
              setPasteNotice('Pasted JSON — check syntax below');
            }
          } else {
            setQaInputStyle('bulk');
            setQaBulkText(clipText);
            setPasteNotice('Pasted from clipboard');
          }
        } else {
          setRawContent(clipText);
          setPasteNotice('Pasted from clipboard');
        }
        window.setTimeout(() => setPasteNotice(null), 2200);
        textareaRef.current?.focus();
      } else {
        setPasteNotice('Clipboard is empty');
        window.setTimeout(() => setPasteNotice(null), 1800);
      }
    } catch {
      setPasteNotice('Press Ctrl+V / Cmd+V inside the box to paste');
      window.setTimeout(() => setPasteNotice(null), 2500);
      textareaRef.current?.focus();
    }
  };

  const handleResetInput = () => {
    setTitle('');
    setImportError(null);
    setImportSuccess(null);
    if (mode === 'qa') {
      setQaBulkText('');
      setQaJsonText('');
      setQaCards([
        { id: `qa_${Date.now()}_1`, question: '', answer: '' },
        { id: `qa_${Date.now()}_2`, question: '', answer: '' },
      ]);
    } else {
      setRawContent('');
      setCodeQuestion('');
      setExpectedOutput('');
    }
    textareaRef.current?.focus();
  };

  const runStudyExtraction = async (payload: {
    text?: string;
    fileBase64?: string;
    mimeType?: string;
  }) => {
    setExtractingNotes(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const targetMode = mode === 'code' ? 'code' : 'qa';
      const res = await fetch('/api/ai/extract-study', {
        method: 'POST',
        headers: buildApiHeaders(),
        body: JSON.stringify({
          ...payload,
          targetMode,
          language,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        title?: string;
        mode?: InputMode;
        language?: CodeLanguage;
        question?: string;
        content?: string;
        expectedOutput?: string;
        qaItems?: QAItem[];
      };

      if (!res.ok) {
        setImportError(data.error || 'Extraction failed.');
        return;
      }

      if (data.title) setTitle(data.title);
      if (targetMode === 'qa' && data.qaItems && data.qaItems.length > 0) {
        setMode('qa');
        setQaCards(data.qaItems);
        setQaBulkText(serializeQAToBulkText(data.qaItems));
        setQaJsonText(serializeQAToJson(data.qaItems));
        setQaInputStyle('cards');
        setImportSuccess(`Extracted ${data.qaItems.length} exam Q&As ready to practice.`);
      } else if (data.content) {
        setMode('code');
        setRawContent(data.content);
        if (data.question) setCodeQuestion(data.question);
        if (data.expectedOutput) setExpectedOutput(data.expectedOutput);
        if (data.language && (CODE_LANGUAGES as readonly string[]).includes(data.language)) {
          setLanguage(data.language);
        }
        setImportSuccess('Extracted programming problem & code snippet.');
      }
      setShowNoteImporter(false);
      setRawStudyNotes('');
    } catch {
      setImportError('Network error reaching study extractor.');
    } finally {
      setExtractingNotes(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 6 * 1024 * 1024) {
      setImportError('File must be under 6MB.');
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isJson = file.type === 'application/json' || ext === 'json';
    const isPdf = file.type === 'application/pdf' || ext === 'pdf';
    const isText = file.type.startsWith('text/') || ext === 'txt' || ext === 'md';

    if (!isPdf && !isText && !isJson) {
      setImportError('Please upload a .json, .pdf, .txt, or .md study file.');
      return;
    }

    if (isJson) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        applyImportedQaJson(text, { targetStyle: 'json', fileName: file.name });
      };
      reader.readAsText(file);
      return;
    }

    if (isText) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        if (text.trim()) {
          void runStudyExtraction({ text });
        }
      };
      reader.readAsText(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      if (base64) {
        void runStudyExtraction({ fileBase64: base64, mimeType: 'application/pdf' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleImportGithub = async () => {
    if (!githubUrl.trim() || importingGithub) return;
    setImportingGithub(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const res = await fetch('/api/github/import', {
        method: 'POST',
        headers: buildApiHeaders(),
        body: JSON.stringify({ url: githubUrl.trim() }),
      });
      const data = (await res.json()) as {
        error?: string;
        title?: string;
        content?: string;
        language?: CodeLanguage;
      };
      if (!res.ok) {
        setImportError(data.error || 'Could not import GitHub file.');
        return;
      }
      if (data.title) setTitle(data.title);
      if (data.content) setRawContent(data.content);
      if (data.language && (CODE_LANGUAGES as readonly string[]).includes(data.language)) {
        setLanguage(data.language);
      }
      setImportSuccess(`Imported ${data.title ?? 'source file'} from GitHub.`);
      setGithubUrl('');
    } catch {
      setImportError('Network error importing from GitHub.');
    } finally {
      setImportingGithub(false);
    }
  };

  const handleAddQaCard = () => {
    setQaCards((prev) => [
      ...prev,
      { id: `qa_${Date.now()}_${prev.length}`, question: '', answer: '' },
    ]);
  };

  const handleUpdateQaCard = (id: string, field: 'question' | 'answer', value: string) => {
    setQaCards((prev) => prev.map((c) => (c.id === id ? { ...c, [field]: value } : c)));
  };

  const handleRemoveQaCard = (id: string) => {
    setQaCards((prev) => (prev.length > 1 ? prev.filter((c) => c.id !== id) : prev));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;

    if (mode === 'qa') {
      const combinedAnswers = resolvedQaItems.map((q) => q.answer).join('\n');
      onStart({
        title: title.trim(),
        content: combinedAnswers,
        mode: 'qa',
        qaItems: resolvedQaItems,
      });
      return;
    }

    onStart({
      title: title.trim(),
      content: normalizedPreview,
      mode,
      language: mode === 'code' ? language : undefined,
      question: mode === 'code' ? codeQuestion.trim() || undefined : undefined,
      expectedOutput: mode === 'code' ? expectedOutput.trim() || undefined : undefined,
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
      return;
    }

    if (e.key === 'Tab' && mode === 'code') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const spaces = ' '.repeat(tabSize);
      const next = rawContent.slice(0, start) + spaces + rawContent.slice(end);
      setRawContent(next);
      window.requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + tabSize;
      });
    }
  };

  return (
    <div className="font-ui mx-auto flex w-full max-w-4xl flex-col px-4 py-5 sm:px-6 sm:py-8 md:px-10">
      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-strong)]">
            Custom Typing Input
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Paste code, upload lecture PDFs or study notes, import from GitHub, or build exam Q&amp;A sets.
          </p>
        </div>
        {canCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close input composer"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* One-Click Study Note & PDF Import Bar */}
      <div className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="font-semibold text-[var(--text-strong)]">
              One-Click Study Note &amp; PDF Import
            </span>
            <span className="text-[var(--text-muted)]">
              Auto-extract {mode === 'code' ? 'a runnable code snippet' : 'exam Q&A pairs'} from notes or PDF
            </span>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.pdf,.txt,.md,application/json,application/pdf,text/plain,text/markdown"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={extractingNotes}
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] disabled:opacity-50 whitespace-nowrap sm:min-h-[36px]"
            >
              {extractingNotes ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              ) : (
                <FileUp className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              <span>{extractingNotes ? 'Extracting...' : 'Upload PDF / Notes / JSON'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNoteImporter((s) => !s)}
              className="flex min-h-[42px] items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] whitespace-nowrap sm:min-h-[36px] sm:border-transparent sm:bg-transparent"
            >
              {showNoteImporter ? 'Hide Raw Notes' : 'Paste Raw Notes'}
            </button>
          </div>
        </div>

        {showNoteImporter && (
          <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
            <textarea
              value={rawStudyNotes}
              onChange={(e) => setRawStudyNotes(e.target.value)}
              rows={4}
              placeholder="Paste raw lecture notes, textbook paragraphs, or syllabus topics here..."
              className="w-full resize-y rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={extractingNotes || rawStudyNotes.trim().length < 15}
                onClick={() => void runStudyExtraction({ text: rawStudyNotes })}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-40 whitespace-nowrap"
              >
                {extractingNotes ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Extract {mode === 'code' ? 'Code Problem' : 'Exam Q&As'}</span>
              </button>
            </div>
          </div>
        )}

        {importError && (
          <div className="mt-2.5 text-xs font-medium text-[var(--error)]">{importError}</div>
        )}
        {importSuccess && (
          <div className="mt-2.5 text-xs font-medium text-[var(--accent)]">{importSuccess}</div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-5">
        {/* Mode Switcher & Metadata Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <div className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1 sm:inline-flex sm:w-auto sm:items-center">
            <button
              type="button"
              onClick={() => setMode('code')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[38px] sm:gap-2 sm:px-3.5 sm:text-sm ${
                mode === 'code'
                  ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span>Programming</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('qa')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[38px] sm:gap-2 sm:px-3.5 sm:text-sm ${
                mode === 'qa'
                  ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span>Exam Q&amp;A</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[38px] sm:gap-2 sm:px-3.5 sm:text-sm ${
                mode === 'text'
                  ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
              }`}
            >
              <AlignLeft className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              <span>Normal Text</span>
            </button>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:flex-1 lg:justify-end">
            {mode === 'code' && (
              <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <span className="whitespace-nowrap">Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as CodeLanguage)}
                  className="min-h-[40px] flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent)] sm:min-h-[38px] sm:flex-none"
                >
                  {CODE_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Optional title (auto-named if blank)"
              className="min-h-[40px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent)] sm:min-h-[38px] sm:min-w-[200px] sm:max-w-xs sm:flex-1"
            />
          </div>
        </div>

        {/* MODE 1: EXAM Q&A COMPOSER */}
        {mode === 'qa' && (
          <div className="space-y-4">
            <input
              ref={jsonFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) =>
                handleJsonFileUpload(e, qaInputStyle === 'cards' ? 'cards' : 'json')
              }
              className="hidden"
            />

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-1 text-xs sm:inline-flex sm:w-auto sm:items-center">
                <button
                  type="button"
                  onClick={() => handleSwitchQaStyle('bulk')}
                  className={`flex min-h-[38px] items-center justify-center rounded-md px-2 py-1.5 font-medium transition-colors whitespace-nowrap sm:min-h-[34px] sm:px-3 ${
                    qaInputStyle === 'bulk'
                      ? 'bg-[var(--bg-canvas)] text-[var(--text-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                  }`}
                >
                  <span className="truncate">Paste Q&amp;A Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchQaStyle('cards')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 font-medium transition-colors whitespace-nowrap sm:min-h-[34px] sm:px-3 ${
                    qaInputStyle === 'cards'
                      ? 'bg-[var(--bg-canvas)] text-[var(--text-strong)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                  }`}
                >
                  <ListPlus className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Question Cards ({qaCards.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchQaStyle('json')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 font-medium transition-colors whitespace-nowrap sm:min-h-[34px] sm:px-3 ${
                    qaInputStyle === 'json'
                      ? 'bg-[var(--bg-canvas)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                  }`}
                >
                  <FileJson className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">JSON Paste / Upload</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums sm:justify-end sm:gap-3">
                <div className="flex items-center gap-2">
                  <span>
                    {resolvedQaItems.length}{' '}
                    {resolvedQaItems.length === 1 ? 'question ready' : 'questions ready'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{stats.chars} answer chars</span>
                </div>
                <button
                  type="button"
                  onClick={handleResetInput}
                  className="flex min-h-[34px] items-center gap-1 rounded-md px-2.5 py-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--error)] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>

            {qaInputStyle === 'bulk' && (
              <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] focus-within:border-[var(--accent)] transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
                  <span>
                    Paste <span className="font-typing text-[var(--text-strong)]">Q:</span> /{' '}
                    <span className="font-typing text-[var(--text-strong)]">A:</span> text or a{' '}
                    <span className="font-typing text-[var(--text-strong)]">JSON</span> array
                  </span>
                  <div className="flex items-center gap-2">
                    {pasteNotice && <span className="text-[var(--accent)]">{pasteNotice}</span>}
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard(false)}
                      className="flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] whitespace-nowrap"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Paste</span>
                    </button>
                  </div>
                </div>

                <textarea
                  ref={textareaRef}
                  value={qaBulkText}
                  onChange={(e) => setQaBulkText(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  rows={10}
                  spellCheck={false}
                  placeholder={`Q1: What is normalization in DBMS?\nA1: Normalization organizes tables to reduce data redundancy and prevent update anomalies.\n\nQ2: What is a primary key?\nA2: A primary key uniquely identifies each record in a relational table and cannot contain null values.\n\n(You can also paste JSON arrays like [{"id": 1, "question": "...", "answer": "..."}])`}
                  className="w-full resize-y bg-transparent p-4 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none"
                />

                {resolvedQaItems.length > 0 && (
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--accent)]">
                        Typing Text Preview — {resolvedQaItems.length}{' '}
                        {resolvedQaItems.length === 1 ? 'Question' : 'Questions'} Parsed
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSwitchQaStyle('cards')}
                        className="text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--accent)] whitespace-nowrap"
                      >
                        Edit in Question Cards →
                      </button>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-2.5 pr-1">
                      {resolvedQaItems.map((qa, idx) => (
                        <div
                          key={qa.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 text-xs space-y-1"
                        >
                          <div className="font-semibold text-[var(--text-strong)]">
                            Q{idx + 1}. {qa.question}
                          </div>
                          <div className="font-typing text-[12px] leading-relaxed text-[var(--text-muted)]">
                            {qa.answer}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {qaInputStyle === 'json' && (
              <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] focus-within:border-[var(--accent)] transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
                  <div className="flex items-center gap-2">
                    <FileJson className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>
                      Paste or upload JSON:{' '}
                      <span className="font-typing text-[var(--text-strong)]">
                        {`[{ "id": 1, "question": "...", "answer": "..." }]`}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {pasteNotice && <span className="mr-1 text-[var(--accent)]">{pasteNotice}</span>}
                    <button
                      type="button"
                      onClick={() => jsonFileInputRef.current?.click()}
                      className="flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Upload .json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard(true)}
                      className="flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Paste JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQaJsonText(SAMPLE_QA_JSON);
                        const parsed = parseQAJson(SAMPLE_QA_JSON, normalizeSmart);
                        if (parsed.items.length > 0) {
                          setQaCards(parsed.items);
                          setQaBulkText(serializeQAToBulkText(parsed.items));
                        }
                        if (!title.trim()) setTitle('WebRTC SFU Exam Q&A');
                      }}
                      className="flex min-h-[34px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] whitespace-nowrap"
                    >
                      <span>Load Example</span>
                    </button>
                  </div>
                </div>

                <textarea
                  ref={textareaRef}
                  value={qaJsonText}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setQaJsonText(nextVal);
                    const parsed = parseQAJson(nextVal, normalizeSmart);
                    if (parsed.items.length > 0) {
                      setQaCards(parsed.items);
                    }
                  }}
                  onKeyDown={handleTextareaKeyDown}
                  rows={11}
                  spellCheck={false}
                  placeholder={SAMPLE_QA_JSON}
                  className="w-full resize-y bg-transparent p-4 font-typing text-[13px] leading-relaxed text-[var(--text-primary)] placeholder-[var(--text-muted)]/60 outline-none"
                />

                {qaJsonParsed.error && qaJsonText.trim().length > 0 && (
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--error)]/10 px-4 py-2.5 text-xs font-medium text-[var(--error)]">
                    {qaJsonParsed.error}
                  </div>
                )}

                {qaJsonParsed.items.length > 0 && (
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--accent)]">
                        Typing Text Preview — {qaJsonParsed.items.length}{' '}
                        {qaJsonParsed.items.length === 1 ? 'Question & Answer' : 'Questions & Answers'}{' '}
                        Ready
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSwitchQaStyle('cards')}
                        className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap"
                      >
                        Open as Question Cards ({qaJsonParsed.items.length})
                      </button>
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                      {qaJsonParsed.items.map((qa, idx) => (
                        <div
                          key={qa.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 p-3 space-y-1.5"
                        >
                          <div className="flex items-start gap-2 text-xs font-semibold text-[var(--text-strong)]">
                            <span className="shrink-0 font-typing text-[var(--accent)]">
                              Q{idx + 1}.
                            </span>
                            <span>{qa.question}</span>
                          </div>
                          <div className="border-l-2 border-[var(--accent)]/40 pl-3 font-typing text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                            {qa.answer}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {qaInputStyle === 'cards' && (
              <div className="space-y-3">
                {/* Quick JSON Paste / Upload Bar inside Question Cards */}
                <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <FileJson className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>
                      Have a JSON Q&amp;A list? Paste or upload{' '}
                      <span className="font-typing text-[var(--text-strong)]">.json</span> directly
                      into cards.
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                    <button
                      type="button"
                      onClick={() => handleSwitchQaStyle('json')}
                      className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[32px]"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Paste JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => jsonFileInputRef.current?.click()}
                      className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] whitespace-nowrap sm:min-h-[32px]"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>Upload .json</span>
                    </button>
                  </div>
                </div>

                {qaCards.map((card, idx) => (
                  <div
                    key={card.id}
                    className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--accent)]">
                        Question {idx + 1}
                      </span>
                      {qaCards.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQaCard(card.id)}
                          aria-label={`Remove Question ${idx + 1}`}
                          className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--error)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={card.question}
                      onChange={(e) => handleUpdateQaCard(card.id, 'question', e.target.value)}
                      placeholder="Enter exam question (displayed as prompt above the answer)..."
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none focus:border-[var(--accent)]"
                    />
                    <textarea
                      value={card.answer}
                      onChange={(e) => handleUpdateQaCard(card.id, 'answer', e.target.value)}
                      rows={3}
                      placeholder="Paste or write the answer you want to practice typing..."
                      className="w-full resize-y rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] px-3.5 py-2 font-typing text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                ))}

                <button
                  type="button"
                  onClick={handleAddQaCard}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-hairline)] py-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Another Question &amp; Answer</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* MODE 2 & 3: PROGRAMMING CODE OR NORMAL TEXT */}
        {mode !== 'qa' && (
          <div className="space-y-4">
            {/* GitHub URL Importer for Programming Mode */}
            {mode === 'code' && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Github className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="url"
                    value={githubUrl}
                    onChange={(e) => setGithubUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleImportGithub();
                      }
                    }}
                    placeholder="Import from GitHub file URL (https://github.com/owner/repo/blob/main/file.ts)"
                    className="min-h-[42px] w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none focus:border-[var(--accent)] sm:min-h-[38px]"
                  />
                </div>
                <button
                  type="button"
                  disabled={importingGithub || !githubUrl.trim()}
                  onClick={() => void handleImportGithub()}
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] disabled:opacity-40 whitespace-nowrap sm:min-h-[38px] sm:w-auto"
                >
                  {importingGithub && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Import GitHub</span>
                </button>
              </div>
            )}

            {/* Programming Problem / Question Input */}
            {mode === 'code' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-muted)]">
                  Programming Question / Problem Statement (optional)
                </label>
                <textarea
                  value={codeQuestion}
                  onChange={(e) => setCodeQuestion(e.target.value)}
                  rows={2}
                  placeholder="e.g., Write a function that reverses a linked list in O(n) time and O(1) space..."
                  className="w-full resize-y rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-2.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none transition-colors focus:border-[var(--accent)]"
                />
              </div>
            )}

            {/* Main Code / Text Input Box */}
            <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] transition-colors focus-within:border-[var(--accent)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
                <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                  <span className="font-medium text-[var(--text-strong)]">
                    {mode === 'code' ? 'Code to Type' : 'Text to Type'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{stats.chars} chars</span>
                  <span aria-hidden="true">·</span>
                  <span>{stats.words} words</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {stats.lines} {stats.lines === 1 ? 'line' : 'lines'}
                  </span>
                  {pasteNotice && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--accent)]">{pasteNotice}</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard(false)}
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] whitespace-nowrap"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Paste</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetInput}
                    disabled={
                      rawContent.length === 0 &&
                      title.length === 0 &&
                      codeQuestion.length === 0 &&
                      expectedOutput.length === 0
                    }
                    className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--error)] disabled:opacity-40 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Input</span>
                  </button>
                </div>
              </div>

              <textarea
                ref={textareaRef}
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                rows={mode === 'code' ? 8 : 10}
                spellCheck={false}
                placeholder={
                  mode === 'code'
                    ? 'Paste or type your solution code here...'
                    : 'Paste or type any article, documentation, essay, or paragraph you want to practice typing...'
                }
                className="w-full resize-y bg-transparent p-4 font-typing text-[15px] leading-relaxed text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
                <div className="flex flex-wrap items-center gap-5">
                  <label className="flex cursor-pointer select-none items-center gap-2">
                    <input
                      type="checkbox"
                      checked={normalizeSmart}
                      onChange={(e) => setNormalizeSmart(e.target.checked)}
                      className="rounded accent-[var(--accent)]"
                    />
                    <span>Convert smart quotes &amp; dashes to keyboard ASCII</span>
                  </label>

                  {mode === 'code' && (
                    <div className="flex items-center gap-2">
                      <span>Tab spaces:</span>
                      <button
                        type="button"
                        onClick={() => setTabSize(2)}
                        className={`rounded px-1.5 py-0.5 font-typing ${
                          tabSize === 2
                            ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                            : 'hover:text-[var(--text-strong)]'
                        }`}
                      >
                        2
                      </button>
                      <button
                        type="button"
                        onClick={() => setTabSize(4)}
                        className={`rounded px-1.5 py-0.5 font-typing ${
                          tabSize === 4
                            ? 'bg-[var(--bg-surface)] text-[var(--accent)]'
                            : 'hover:text-[var(--text-strong)]'
                        }`}
                      >
                        4
                      </button>
                    </div>
                  )}
                </div>

                <span className="text-[11px] text-[var(--text-muted)]">
                  Ctrl / Cmd + Enter to start
                </span>
              </div>
            </div>

            {/* Programming Expected Output Input */}
            {mode === 'code' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
                    <Terminal className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Expected Output (optional — checked against live JS/TS/Python stdout)</span>
                  </label>
                </div>
                <textarea
                  value={expectedOutput}
                  onChange={(e) => setExpectedOutput(e.target.value)}
                  rows={3}
                  spellCheck={false}
                  placeholder="Paste the expected console output here (e.g., [0,1])..."
                  className="w-full resize-y rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-input)] px-4 py-2.5 font-typing text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)]/70 outline-none transition-colors focus:border-[var(--accent)]"
                />
              </div>
            )}
          </div>
        )}

        {/* Starter Templates */}
        <div>
          <div className="mb-2.5 text-xs font-medium text-[var(--text-muted)]">
            Or load a starter{' '}
            {mode === 'code'
              ? 'programming problem'
              : mode === 'qa'
                ? 'exam Q&A set'
                : 'text passage'}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {filteredPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setTitle(preset.title);
                  if (preset.mode === 'qa' && preset.qaItems) {
                    setQaCards(preset.qaItems);
                    setQaBulkText(serializeQAToBulkText(preset.qaItems));
                    setQaJsonText(serializeQAToJson(preset.qaItems));
                  } else {
                    setRawContent(preset.content);
                    setCodeQuestion(preset.question ?? '');
                    setExpectedOutput(preset.expectedOutput ?? '');
                    if (preset.language) setLanguage(preset.language);
                  }
                }}
                className="flex flex-col items-start gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--accent)]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-[var(--text-strong)]">
                    {preset.title}
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
                    {preset.mode === 'qa'
                      ? `${preset.qaItems?.length ?? 0} Q&As`
                      : preset.language ?? `${preset.content.length} chars`}
                  </span>
                </div>
                <span className="w-full truncate text-xs text-[var(--text-muted)]">
                  {preset.mode === 'qa'
                    ? preset.qaItems?.[0]?.question ?? ''
                    : preset.question || preset.content.split('\n')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Primary Action Row */}
        <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          {canCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)] whitespace-nowrap sm:min-h-[42px] sm:w-auto sm:border-transparent"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={!canSubmit}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap sm:min-h-[42px] sm:w-auto"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Start Typing Test</span>
          </button>
        </div>
      </form>
    </div>
  );
};
