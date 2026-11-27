import {
  AuthUser,
  CharState,
  DsaProblem,
  HistoryItem,
  TypingResult,
  TypingSettings,
  UserProfile,
} from '../types/typing';
import type { NavDestination } from '../components/Sidebar';
import type { SnippetPayload } from '../hooks/useTypingHistory';

const CLIENT_ID_STORAGE_KEY = 'typebench_client_id_v1';

export function getOrCreateClientId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const generated = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return 'default';
  }
}

export function buildApiHeaders(token?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Client-Id': getOrCreateClientId(),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export interface TypingProgressDraft {
  itemId: string;
  cursor: number;
  typedChars: string[];
  charStates: CharState[];
  elapsedMs: number;
  savedAt?: number;
}

export interface WorkspaceResumeState {
  view: NavDestination;
  activeItemId: string | null;
  activeResultId?: string | null;
  activeDsaCategory?: string | null;
  activeDsaPage?: number;
  activeDsaProblemId?: string | null;
  activeDsaStep?: number | null;
  typingDraft?: TypingProgressDraft | null;
}

export interface WorkspaceBootstrapResponse {
  history: HistoryItem[];
  settings: TypingSettings;
  profile: UserProfile;
  completedDsaIds: string[];
  customDsaProblems: DsaProblem[];
  customDsaCategories: string[];
  resumeState?: WorkspaceResumeState;
  user?: AuthUser | null;
}

export async function fetchAuthMe(token?: string | null): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: buildApiHeaders(token),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: AuthUser };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function fetchWorkspaceBootstrap(
  token: string | null
): Promise<WorkspaceBootstrapResponse | null> {
  try {
    const res = await fetch('/api/workspace', {
      method: 'GET',
      credentials: 'same-origin',
      headers: buildApiHeaders(token),
    });
    if (!res.ok) return null;
    return (await res.json()) as WorkspaceBootstrapResponse;
  } catch {
    return null;
  }
}

export async function updateWorkspaceStateApi(
  updates: Partial<WorkspaceResumeState>,
  token: string | null
): Promise<void> {
  try {
    await fetch('/api/workspace/state', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: buildApiHeaders(token),
      body: JSON.stringify(updates),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function createSnippetApi(
  id: string,
  payload: SnippetPayload,
  token: string | null
): Promise<HistoryItem | null> {
  try {
    const res = await fetch('/api/workspace/snippets', {
      method: 'POST',
      headers: buildApiHeaders(token),
      body: JSON.stringify({ id, ...payload }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { item?: HistoryItem };
    return data.item ?? null;
  } catch {
    return null;
  }
}

export async function updateSnippetApi(
  id: string,
  updates: SnippetPayload,
  token: string | null
): Promise<HistoryItem | null> {
  try {
    const res = await fetch(`/api/workspace/snippets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: buildApiHeaders(token),
      body: JSON.stringify(updates),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { item?: HistoryItem };
    return data.item ?? null;
  } catch {
    return null;
  }
}

export async function touchSnippetApi(id: string, token: string | null): Promise<void> {
  try {
    await fetch(`/api/workspace/snippets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: buildApiHeaders(token),
      body: JSON.stringify({ touchOnly: true }),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function deleteSnippetApi(id: string, token: string | null): Promise<void> {
  try {
    await fetch(`/api/workspace/snippets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildApiHeaders(token),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function clearSnippetsApi(token: string | null): Promise<void> {
  try {
    await fetch('/api/workspace/snippets/clear', {
      method: 'POST',
      headers: buildApiHeaders(token),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function recordSnippetResultApi(
  snippetId: string,
  result: TypingResult,
  dateKey: string,
  completedDsaId: string | undefined,
  token: string | null
): Promise<{ item?: HistoryItem; profile?: UserProfile; completedDsaIds?: string[] } | null> {
  try {
    const res = await fetch(`/api/workspace/snippets/${encodeURIComponent(snippetId)}/results`, {
      method: 'POST',
      headers: buildApiHeaders(token),
      body: JSON.stringify({
        result,
        dateKey,
        completedDsaId: completedDsaId || undefined,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      item?: HistoryItem;
      profile?: UserProfile;
      completedDsaIds?: string[];
    };
  } catch {
    return null;
  }
}

export async function updateSettingsApi(
  updates: Partial<TypingSettings>,
  token: string | null
): Promise<void> {
  try {
    await fetch('/api/workspace/settings', {
      method: 'PATCH',
      headers: buildApiHeaders(token),
      body: JSON.stringify(updates),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function updateProfileApi(
  updates: Partial<Pick<UserProfile, 'displayName' | 'dailyGoalSessions' | 'plan'>>,
  token: string | null
): Promise<void> {
  try {
    await fetch('/api/workspace/profile', {
      method: 'PATCH',
      headers: buildApiHeaders(token),
      body: JSON.stringify(updates),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function completeDsaApi(dsaId: string, token: string | null): Promise<void> {
  try {
    await fetch('/api/workspace/dsa/complete', {
      method: 'POST',
      headers: buildApiHeaders(token),
      body: JSON.stringify({ dsaId }),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function addCustomDsaCategoryApi(name: string, token: string | null): Promise<void> {
  try {
    await fetch('/api/workspace/dsa/categories', {
      method: 'POST',
      headers: buildApiHeaders(token),
      body: JSON.stringify({ name }),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function deleteCustomDsaCategoryApi(
  name: string,
  token: string | null
): Promise<void> {
  try {
    await fetch(`/api/workspace/dsa/categories?name=${encodeURIComponent(name)}`, {
      method: 'DELETE',
      headers: buildApiHeaders(token),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function createCustomDsaProblemApi(
  problem: DsaProblem,
  token: string | null
): Promise<void> {
  try {
    await fetch('/api/workspace/dsa/problems', {
      method: 'POST',
      headers: buildApiHeaders(token),
      body: JSON.stringify(problem),
    });
  } catch {
    // Ignore offline error gracefully
  }
}

export async function deleteCustomDsaProblemApi(
  id: string,
  token: string | null
): Promise<void> {
  try {
    await fetch(`/api/workspace/dsa/problems/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildApiHeaders(token),
    });
  } catch {
    // Ignore offline error gracefully
  }
}
