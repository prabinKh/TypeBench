import React from 'react';
import { Check, Crown, X } from 'lucide-react';

interface PlansModalProps {
  currentPlan: 'free' | 'pro';
  onClose: () => void;
}

const FREE_FEATURES = [
  'Unlimited custom code, Exam Q&A, and text typing tests',
  'Zero-lag smooth caret with Bar, Block, Outline & Line styles',
  'Progressive Blind & Fade 40% active recall mode',
  'Real in-browser JS, TypeScript & Python code execution',
  '1-click Shareable Study Decks & Live Multiplayer Races',
  'All 4 custom themes (Serika, Nord, Tokyo Night, Paper Light)',
  'Synthesized mechanical switch audio (Thocky, Creamy, Tactile, Clicky)',
];

const PRO_FEATURES = [
  'Unlimited AI lecture PDF & study note Q&A extraction',
  'Full Anki-style Spaced Repetition (SRS) automated schedules',
  'Private classroom study groups & cohort race leaderboards',
  'Unlimited GitHub repository track imports & custom Blind 75 drills',
  '90-day WPM, accuracy & weak-key telemetry archive',
];

export const PlansModal: React.FC<PlansModalProps> = ({ currentPlan, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-modal-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="font-ui max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[var(--text-primary)] shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
              <Crown className="h-4 w-4" />
              <span>Transparent Freemium Model</span>
            </div>
            <h2
              id="plans-modal-title"
              className="mt-1 text-xl font-semibold text-[var(--text-strong)]"
            >
              TypeBench Free vs Pro
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Core typing, custom paste, multiplayer races, and shared public decks remain 100% free forever.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plans modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-strong)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Free Tier */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div>
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-[var(--text-strong)]">Free</h3>
                <span className="text-2xl font-bold text-[var(--text-strong)] tabular-nums">$0</span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Everything students &amp; developers need daily.
              </p>

              <ul className="mt-4 space-y-2.5 text-xs text-[var(--text-primary)]">
                {FREE_FEATURES.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 border-t border-[var(--border-subtle)] pt-3 text-center text-xs font-semibold text-[var(--accent)]">
              {currentPlan === 'free' ? 'Current Active Plan' : 'Always Free'}
            </div>
          </div>

          {/* Pro Tier */}
          <div className="flex flex-col justify-between rounded-xl border border-[var(--accent)] bg-[var(--bg-elevated)] p-5">
            <div>
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-[var(--text-strong)]">Pro</h3>
                <div className="tabular-nums">
                  <span className="text-2xl font-bold text-[var(--accent)]">$7</span>
                  <span className="text-xs text-[var(--text-muted)]"> / month</span>
                </div>
              </div>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Built for intense exam prep &amp; technical interview sprints.
              </p>

              <ul className="mt-4 space-y-2.5 text-xs text-[var(--text-primary)]">
                {PRO_FEATURES.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 border-t border-[var(--border-subtle)] pt-3 text-center text-xs text-[var(--text-muted)]">
              All Pro study features are currently unlocked in preview.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
