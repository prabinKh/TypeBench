import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Any, Optional, Tuple

from django.db import transaction

from .models import (
    AccountUser,
    AuthToken,
    CustomDsaProblem,
    SnippetItem,
    WorkspaceProfile,
)

DAY_MS = 24 * 60 * 60 * 1000
TOKEN_TTL_MS = 7 * DAY_MS
DECK_ID_REGEX = re.compile(r'^[a-zA-Z0-9_-]{4,24}$')
CLIENT_ID_REGEX = re.compile(r'^[a-zA-Z0-9_-]{4,64}$')
EMAIL_REGEX = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')

MAX_DECK_BYTES = 128 * 1024
MAX_GITHUB_BYTES = 64 * 1024
MAX_AI_BASE64_BYTES = 8 * 1024 * 1024
ALLOWED_AI_MIMES = {'application/pdf', 'text/plain', 'text/markdown'}

ALLOWLISTED_DSA_REPOS = {
    'priyanshu': {
        'owner': 'Priyanshu-Ganatra',
        'repo': 'Leetcode-Codestudio-And-DSA-problems',
        'branch': 'main',
    },
    'shubhanshu': {
        'owner': 'shubhanshurav',
        'repo': 'Interview-Preparation-Notes',
        'branch': 'main',
    },
    'withaarzoo': {
        'owner': 'withaarzoo',
        'repo': 'LeetCode-Solutions',
        'branch': 'main',
        'subPath': 'Algorithms/src',
    },
    'kartik': {
        'owner': 'KartikKarakoti',
        'repo': 'LeetCode_Daily_Question_2026',
        'branch': 'main',
    },
    'yash': {
        'owner': 'Yashmenaria1',
        'repo': 'Leetcode_daily_solutions',
        'branch': 'main',
    },
}

EXT_TO_LANGUAGE = {
    'ts': 'TypeScript',
    'tsx': 'TypeScript',
    'js': 'JavaScript',
    'jsx': 'JavaScript',
    'mjs': 'JavaScript',
    'cjs': 'JavaScript',
    'py': 'Python',
    'rs': 'Rust',
    'go': 'Go',
    'cpp': 'C++',
    'cc': 'C++',
    'cxx': 'C++',
    'hpp': 'C++',
    'h': 'C++',
    'java': 'Java',
    'sql': 'SQL',
    'html': 'HTML/CSS',
    'css': 'HTML/CSS',
}

DEFAULT_SETTINGS = {
    'autoIndent': True,
    'stopOnError': False,
    'soundEnabled': False,
    'soundProfile': 'off',
    'showLiveMetrics': True,
    'smoothCaret': 'medium',
    'caretStyle': 'default',
    'theme': 'serika',
    'syntaxHighlighting': True,
    'recallLevel': 'full',
}

DEFAULT_RESUME_STATE = {
    'view': 'home',
    'activeItemId': None,
    'activeResultId': None,
    'activeDsaCategory': None,
    'activeDsaPage': 1,
    'activeDsaProblemId': None,
    'activeDsaStep': None,
    'typingDraft': None,
}

VALID_VIEWS = {'home', 'typing', 'input', 'results', 'review', 'packs', 'race', 'profile'}

STARTER_SNIPPETS = [
    {
        'client_id': 'starter_preset-js-two-sum',
        'title': 'Blind 75: Two Sum (Hash Map)',
        'mode': 'code',
        'language': 'JavaScript',
        'question': (
            'Given an array of integers nums and an integer target, return the indices '
            'of the two numbers that add up to target in O(n) time.'
        ),
        'content': (
            'function twoSum(nums, target) {\n'
            '  const seen = new Map();\n'
            '  for (let i = 0; i < nums.length; i++) {\n'
            '    const complement = target - nums[i];\n'
            '    if (seen.has(complement)) {\n'
            '      return [seen.get(complement), i];\n'
            '    }\n'
            '    seen.set(nums[i], i);\n'
            '  }\n'
            '  return [];\n'
            '}\n'
            'console.log(twoSum([2, 7, 11, 15], 9));'
        ),
        'expected_output': '[0,1]',
    },
    {
        'client_id': 'starter_preset-qa-cs-exam',
        'title': 'Operating Systems & DBMS Exam Prep',
        'mode': 'qa',
        'qa_items': [
            {
                'id': 'qa-os-1',
                'question': 'What is a deadlock in an operating system, and what are its four necessary conditions?',
                'answer': (
                    'A deadlock occurs when two or more processes wait indefinitely for resources held by each other. '
                    'The four Coffman conditions are mutual exclusion, hold and wait, no preemption, and circular wait.'
                ),
            },
            {
                'id': 'qa-os-2',
                'question': 'Explain the ACID properties of a database transaction.',
                'answer': (
                    'ACID stands for Atomicity, Consistency, Isolation, and Durability. Together they ensure '
                    'transactions complete fully or roll back cleanly while keeping database state valid across '
                    'concurrent operations and crashes.'
                ),
            },
            {
                'id': 'qa-os-3',
                'question': 'What is the difference between a process and a thread?',
                'answer': (
                    'A process is an independent program in execution with its own isolated memory space, whereas '
                    'a thread is a lightweight execution unit inside a process that shares heap memory and file '
                    'descriptors with sibling threads.'
                ),
            },
        ],
        'content': (
            'A deadlock occurs when two or more processes wait indefinitely for resources held by each other. '
            'The four Coffman conditions are mutual exclusion, hold and wait, no preemption, and circular wait.\n'
            'ACID stands for Atomicity, Consistency, Isolation, and Durability. Together they ensure '
            'transactions complete fully or roll back cleanly while keeping database state valid across '
            'concurrent operations and crashes.\n'
            'A process is an independent program in execution with its own isolated memory space, whereas '
            'a thread is a lightweight execution unit inside a process that shares heap memory and file '
            'descriptors with sibling threads.'
        ),
    },
    {
        'client_id': 'starter_preset-text-craft',
        'title': 'Deliberate Practice & Rhythm',
        'mode': 'text',
        'content': (
            'Typing fluency is rarely built by rushing through mistakes. True speed emerges when your fingers '
            'learn clean, repeatable patterns and maintain steady rhythm from the first word to the last. '
            'Focus on accuracy first, relax your shoulders, and let consistent pacing carry your words per '
            'minute higher with every session.'
        ),
    },
]


def now_ms() -> int:
    return int(time.time() * 1000)


def sanitize_string(val: Any, max_len: int) -> str:
    if not isinstance(val, str):
        return ''
    return val[:max_len]


def normalize_settings(raw: Any) -> dict:
    merged = dict(DEFAULT_SETTINGS)
    if not isinstance(raw, dict):
        return merged

    if raw.get('smoothCaret') in ('off', 'fast', 'medium', 'slow'):
        merged['smoothCaret'] = raw['smoothCaret']
    elif isinstance(raw.get('smoothCaret'), bool):
        merged['smoothCaret'] = 'medium' if raw['smoothCaret'] else 'off'

    if raw.get('caretStyle') in ('default', 'block', 'outline', 'underline'):
        merged['caretStyle'] = raw['caretStyle']

    if raw.get('theme') in ('serika', 'nord', 'tokyo', 'paper'):
        merged['theme'] = raw['theme']

    if raw.get('soundProfile') in ('off', 'thocky', 'creamy', 'tactile', 'clicky'):
        merged['soundProfile'] = raw['soundProfile']
    elif raw.get('soundEnabled') is True:
        merged['soundProfile'] = 'thocky'

    merged['soundEnabled'] = merged['soundProfile'] != 'off'

    if raw.get('recallLevel') in ('full', 'fade', 'blind'):
        merged['recallLevel'] = raw['recallLevel']

    for bool_key in ('autoIndent', 'stopOnError', 'showLiveMetrics', 'syntaxHighlighting'):
        if isinstance(raw.get(bool_key), bool):
            merged[bool_key] = raw[bool_key]

    return merged


def normalize_resume_state(raw: Any) -> dict:
    merged = dict(DEFAULT_RESUME_STATE)
    if not isinstance(raw, dict):
        return merged

    if raw.get('view') in VALID_VIEWS:
        merged['view'] = raw['view']

    for str_key in ('activeItemId', 'activeResultId', 'activeDsaCategory', 'activeDsaProblemId'):
        val = raw.get(str_key)
        merged[str_key] = sanitize_string(val, 160).strip() or None if isinstance(val, str) else None

    page = raw.get('activeDsaPage')
    try:
        merged['activeDsaPage'] = max(1, int(page)) if page is not None else 1
    except (TypeError, ValueError):
        merged['activeDsaPage'] = 1

    step = raw.get('activeDsaStep')
    try:
        merged['activeDsaStep'] = max(1, int(step)) if step is not None else None
    except (TypeError, ValueError):
        merged['activeDsaStep'] = None

    draft = raw.get('typingDraft')
    if isinstance(draft, dict) and isinstance(draft.get('itemId'), str) and draft['itemId'].strip():
        typed_chars = draft.get('typedChars')
        char_states = draft.get('charStates')
        if isinstance(typed_chars, list) and isinstance(char_states, list):
            try:
                cursor_val = max(0, int(draft.get('cursor') or 0))
            except (TypeError, ValueError):
                cursor_val = 0
            try:
                elapsed_val = max(0, int(draft.get('elapsedMs') or 0))
            except (TypeError, ValueError):
                elapsed_val = 0
            merged['typingDraft'] = {
                'itemId': sanitize_string(draft['itemId'], 160).strip(),
                'cursor': cursor_val,
                'typedChars': [str(c)[:2] for c in typed_chars[:60_000]],
                'charStates': [
                    s if s in ('untyped', 'correct', 'incorrect', 'auto') else 'untyped'
                    for s in char_states[:60_000]
                ],
                'elapsedMs': elapsed_val,
                'savedAt': int(draft.get('savedAt') or now_ms()),
            }
    return merged


def extract_bearer_token(request) -> Optional[str]:
    auth = request.headers.get('Authorization', '')
    if auth.startswith('Bearer '):
        token = auth[len('Bearer '):].strip()
        if token:
            return token
    cookie_token = request.COOKIES.get('tb_auth_token', '').strip()
    return cookie_token or None


def get_authenticated_user(request) -> Optional[AccountUser]:
    token = extract_bearer_token(request)
    if not token:
        return None
    auth_token = (
        AuthToken.objects.select_related('user')
        .filter(token=token, revoked=False, expires_at__gt=now_ms())
        .first()
    )
    return auth_token.user if auth_token else None


def get_client_id(request) -> str:
    raw = request.headers.get('X-Client-Id', '').strip()
    if CLIENT_ID_REGEX.match(raw):
        return raw
    cookie_cid = request.COOKIES.get('tb_client_id', '').strip()
    if CLIENT_ID_REGEX.match(cookie_cid):
        return cookie_cid
    generated = getattr(request, '_generated_client_id', None)
    if not generated:
        generated = f'cli_{secrets.token_hex(8)}'
        setattr(request, '_generated_client_id', generated)
    return generated


def seed_starters(workspace: WorkspaceProfile) -> None:
    base_ts = now_ms()
    for idx, starter in enumerate(STARTER_SNIPPETS):
        ts = base_ts - idx * 60_000
        SnippetItem.objects.create(
            workspace=workspace,
            client_id=starter['client_id'],
            title=starter['title'],
            content=starter['content'],
            mode=starter['mode'],
            language=starter.get('language'),
            question=starter.get('question'),
            expected_output=starter.get('expected_output'),
            qa_items=starter.get('qa_items'),
            created_at=ts,
            last_practiced_at=ts,
        )


def get_or_create_workspace_for_user(user: AccountUser) -> WorkspaceProfile:
    ws_key = f'user:{user.id}'
    ws, created = WorkspaceProfile.objects.get_or_create(
        workspace_key=ws_key,
        defaults={
            'user': user,
            'display_name': user.display_name,
            'daily_goal_sessions': 5,
            'plan': 'free',
            'settings': dict(DEFAULT_SETTINGS),
            'daily_logs': {},
            'session_history': [],
            'completed_dsa_ids': list(user.completed_dsa_ids or []),
            'custom_dsa_categories': [],
            'resume_state': dict(DEFAULT_RESUME_STATE),
            'updated_at': now_ms(),
        },
    )
    if created:
        seed_starters(ws)
    return ws


def resolve_workspace(request) -> Tuple[WorkspaceProfile, Optional[AccountUser]]:
    user = get_authenticated_user(request)
    if user:
        return get_or_create_workspace_for_user(user), user

    client_id = get_client_id(request)
    ws_key = f'guest:{client_id}'
    ws, created = WorkspaceProfile.objects.get_or_create(
        workspace_key=ws_key,
        defaults={
            'user': None,
            'display_name': 'Typist',
            'daily_goal_sessions': 5,
            'plan': 'free',
            'settings': dict(DEFAULT_SETTINGS),
            'daily_logs': {},
            'session_history': [],
            'completed_dsa_ids': [],
            'custom_dsa_categories': [],
            'resume_state': dict(DEFAULT_RESUME_STATE),
            'updated_at': now_ms(),
        },
    )
    if created:
        seed_starters(ws)
    return ws, None


@transaction.atomic
def merge_guest_workspace_into_user(client_id: str, user: AccountUser) -> WorkspaceProfile:
    user_ws = get_or_create_workspace_for_user(user)
    if not client_id or client_id == 'default':
        return user_ws
    guest_ws = WorkspaceProfile.objects.filter(workspace_key=f'guest:{client_id}').first()
    if not guest_ws:
        return user_ws

    # Merge completed DSA IDs
    merged_dsa = list(
        dict.fromkeys(
            list(user.completed_dsa_ids or [])
            + list(user_ws.completed_dsa_ids or [])
            + list(guest_ws.completed_dsa_ids or [])
        )
    )
    user.completed_dsa_ids = merged_dsa
    user.save(update_fields=['completed_dsa_ids'])
    user_ws.completed_dsa_ids = merged_dsa

    # Merge custom DSA categories
    existing_cats_lower = {c.lower() for c in (user_ws.custom_dsa_categories or [])}
    merged_cats = list(user_ws.custom_dsa_categories or [])
    for cat in guest_ws.custom_dsa_categories or []:
        if isinstance(cat, str) and cat.strip() and cat.lower() not in existing_cats_lower:
            merged_cats.append(cat.strip())
            existing_cats_lower.add(cat.lower())
    user_ws.custom_dsa_categories = merged_cats

    # Merge custom DSA problems
    existing_prob_ids = set(user_ws.custom_dsa_problems.values_list('client_id', flat=True))
    for gp in guest_ws.custom_dsa_problems.all():
        if gp.client_id not in existing_prob_ids:
            CustomDsaProblem.objects.create(
                workspace=user_ws,
                client_id=gp.client_id,
                order=gp.order,
                category=gp.category,
                title=gp.title,
                difficulty=gp.difficulty,
                language=gp.language,
                source_repo=gp.source_repo,
                source_repo_name=gp.source_repo_name,
                source_file=gp.source_file,
                question=gp.question,
                code=gp.code,
                expected_output=gp.expected_output,
                answer_explanation=gp.answer_explanation,
                time_complexity=gp.time_complexity,
                space_complexity=gp.space_complexity,
                created_at=gp.created_at,
            )

    # Merge non-untouched guest snippets
    existing_snippet_ids = set(user_ws.snippets.values_list('client_id', flat=True))
    for gs in guest_ws.snippets.all():
        is_untouched_starter = gs.client_id.startswith('starter_preset-') and gs.attempts == 0
        if is_untouched_starter:
            continue
        if gs.client_id not in existing_snippet_ids:
            SnippetItem.objects.create(
                workspace=user_ws,
                client_id=gs.client_id,
                title=gs.title,
                content=gs.content,
                mode=gs.mode,
                language=gs.language,
                question=gs.question,
                expected_output=gs.expected_output,
                qa_items=gs.qa_items,
                created_at=gs.created_at,
                last_practiced_at=gs.last_practiced_at,
                attempts=gs.attempts,
                best_wpm=gs.best_wpm,
                best_accuracy=gs.best_accuracy,
                last_result=gs.last_result,
                recent_results=gs.recent_results,
                srs_interval_days=gs.srs_interval_days,
                srs_next_review_at=gs.srs_next_review_at,
                srs_stage=gs.srs_stage,
                srs_streak=gs.srs_streak,
                source_tag=gs.source_tag,
                dsa_problem_id=gs.dsa_problem_id,
                dsa_category=gs.dsa_category,
            )

    # Merge daily logs and session history if user workspace has fewer entries
    user_logs = dict(user_ws.daily_logs or {})
    for dk, g_log in (guest_ws.daily_logs or {}).items():
        if dk not in user_logs and isinstance(g_log, dict):
            user_logs[dk] = g_log
    user_ws.daily_logs = user_logs

    seen_ts = {s.get('timestamp') for s in (user_ws.session_history or []) if isinstance(s, dict)}
    merged_hist = list(user_ws.session_history or [])
    for s in guest_ws.session_history or []:
        if isinstance(s, dict) and s.get('timestamp') not in seen_ts:
            merged_hist.append(s)
            seen_ts.add(s.get('timestamp'))
    merged_hist.sort(key=lambda x: x.get('timestamp', 0))
    user_ws.session_history = merged_hist[-120:]

    cur_resume = normalize_resume_state(user_ws.resume_state)
    guest_resume = normalize_resume_state(guest_ws.resume_state)
    if cur_resume.get('view') == 'home' and not cur_resume.get('activeItemId') and (
        guest_resume.get('activeItemId') or guest_resume.get('view') != 'home'
    ):
        user_ws.resume_state = guest_resume

    user_ws.updated_at = now_ms()
    user_ws.save()
    # Consume the guest workspace so another user on the same browser cannot inherit it
    guest_ws.delete()
    return user_ws


def workspace_to_payload(workspace: WorkspaceProfile, user: Optional[AccountUser]) -> dict:
    snippets = [s.to_frontend_dict() for s in workspace.snippets.all()]
    custom_problems = [p.to_frontend_dict() for p in workspace.custom_dsa_problems.all()]
    completed = (
        list(
            dict.fromkeys(
                list(user.completed_dsa_ids or []) + list(workspace.completed_dsa_ids or [])
            )
        )
        if user
        else list(workspace.completed_dsa_ids or [])
    )
    return {
        'history': snippets,
        'settings': normalize_settings(workspace.settings),
        'profile': {
            'displayName': user.display_name if user else workspace.display_name,
            'dailyGoalSessions': workspace.daily_goal_sessions,
            'plan': workspace.plan if workspace.plan in ('free', 'pro') else 'free',
            'dailyLogs': workspace.daily_logs or {},
            'sessionHistory': list(workspace.session_history or []),
        },
        'completedDsaIds': completed,
        'customDsaProblems': custom_problems,
        'customDsaCategories': list(workspace.custom_dsa_categories or []),
        'resumeState': normalize_resume_state(workspace.resume_state),
        'user': user.to_public_dict() if user else None,
    }


def compute_next_srs_schedule(snippet: SnippetItem, accuracy: float, incorrect_count: int) -> dict:
    prev_interval = snippet.srs_interval_days or 0
    prev_streak = snippet.srs_streak or 0
    ts = now_ms()

    if accuracy < 90 or incorrect_count > 0:
        return {
            'srsIntervalDays': 1,
            'srsNextReviewAt': ts + DAY_MS,
            'srsStage': 'learning',
            'srsStreak': 0,
        }

    next_streak = prev_streak + 1
    if accuracy >= 97:
        if prev_interval <= 0:
            next_interval = 3
        elif prev_interval < 3:
            next_interval = 3
        elif prev_interval < 7:
            next_interval = 7
        elif prev_interval < 14:
            next_interval = 14
        else:
            next_interval = 30
    else:
        if prev_interval <= 0:
            next_interval = 1
        elif prev_interval < 3:
            next_interval = 3
        elif prev_interval < 7:
            next_interval = 7
        else:
            next_interval = 14

    stage = 'mastered' if next_interval >= 14 else ('review' if next_interval >= 3 else 'learning')
    return {
        'srsIntervalDays': next_interval,
        'srsNextReviewAt': ts + next_interval * DAY_MS,
        'srsStage': stage,
        'srsStreak': next_streak,
    }


def to_date_key(ts_ms: int) -> str:
    return datetime.fromtimestamp(ts_ms / 1000.0).strftime('%Y-%m-%d')


def derive_snippet_title(
    content: str,
    mode: str,
    language: Optional[str] = None,
    qa_items: Optional[list] = None,
    question: Optional[str] = None,
) -> str:
    if mode == 'qa' and qa_items and isinstance(qa_items, list) and len(qa_items) > 0:
        first_q = str(qa_items[0].get('question', '')).strip()
        if first_q:
            return first_q[:42] + ('...' if len(first_q) > 42 else '')
    if mode == 'code' and question and question.strip():
        q = question.strip()
        return q[:42] + ('...' if len(q) > 42 else '')
    lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
    first = lines[0] if lines else 'Practice Snippet'
    if mode == 'code' and language:
        return f'{language}: {first[:36]}'
    return first[:42] + ('...' if len(first) > 42 else '')


def infer_dsa_algorithm_category(name: str) -> str:
    lower = name.lower()
    if re.search(r'tree|bst|node|leaf|depth|root|forest|ancestor', lower):
        return 'Trees & BST'
    if re.search(r'graph|path|matrix|island|bfs|dfs|grid|topo|shortest|dijkstra', lower):
        return 'Graphs & Shortest Paths'
    if re.search(r'dp|dynamic|subsequence|partition|knapsack|chain|grid|paint|greedy|jump|stock', lower):
        return 'Dynamic Programming & Greedy'
    if re.search(r'bit|binary|complement|xor|divisor|number|prime|math|base 10', lower):
        return 'Bit Manipulation & Math'
    if re.search(r'stack|queue|linked|list|parenthes|brace|bracket', lower):
        return 'Stacks, Queues & Linked Lists'
    if re.search(r'recurs|backtrack|palindrome|fibonacci|permut|subset|happy string', lower):
        return 'Recursion & Backtracking'
    if re.search(r'sort|merge|quick|binary search|mountain|insertion', lower):
        return 'Sorting & Binary Search'
    return 'Arrays & Two Pointers'


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def http_get_no_redirect(url: str, headers: dict, timeout: float = 8.0) -> Tuple[int, dict, bytes]:
    opener = urllib.request.build_opener(NoRedirectHandler())
    req = urllib.request.Request(url, headers=headers, method='GET')
    try:
        with opener.open(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers), resp.read(MAX_GITHUB_BYTES + 1024)
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers or {}), err.read() if err.fp else b''


def call_gemini_extract(parts: list, schema: dict) -> dict:
    api_key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not api_key or api_key == 'MY_GEMINI_API_KEY':
        raise RuntimeError('MISSING_GEMINI_KEY')

    endpoint = (
        'https://generativelanguage.googleapis.com/v1beta/models/'
        f'gemini-2.5-flash:generateContent?key={urllib.parse.quote(api_key)}'
    )
    payload = {
        'contents': [{'role': 'user', 'parts': parts}],
        'generationConfig': {
            'responseMimeType': 'application/json',
            'responseSchema': schema,
        },
    }
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'Content-Type': 'application/json',
            'User-Agent': 'typebench-django-backend',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = json.loads(resp.read().decode('utf-8'))

    candidates = raw.get('candidates') or []
    text_out = '{}'
    if candidates:
        c_parts = candidates[0].get('content', {}).get('parts') or []
        if c_parts and 'text' in c_parts[0]:
            text_out = c_parts[0]['text']
    return json.loads(text_out)


def create_auth_token(user: AccountUser) -> str:
    ts = now_ms()
    token = f'tb_{secrets.token_urlsafe(32)}'
    AuthToken.objects.create(
        token=token,
        user=user,
        revoked=False,
        created_at=ts,
        expires_at=ts + TOKEN_TTL_MS,
    )
    return token
