import re
import secrets
import urllib.parse
from typing import Any

from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .helpers import (
    ALLOWLISTED_DSA_REPOS,
    ALLOWED_AI_MIMES,
    CLIENT_ID_REGEX,
    DECK_ID_REGEX,
    EMAIL_REGEX,
    EXT_TO_LANGUAGE,
    MAX_AI_BASE64_BYTES,
    MAX_DECK_BYTES,
    MAX_GITHUB_BYTES,
    call_gemini_extract,
    compute_next_srs_schedule,
    create_auth_token,
    derive_snippet_title,
    extract_bearer_token,
    get_authenticated_user,
    get_client_id,
    get_or_create_workspace_for_user,
    http_get_no_redirect,
    infer_dsa_algorithm_category,
    merge_guest_workspace_into_user,
    normalize_resume_state,
    normalize_settings,
    now_ms,
    resolve_workspace,
    sanitize_string,
    to_date_key,
    workspace_to_payload,
)
from .models import (
    AccountUser,
    AuthToken,
    CustomDsaProblem,
    SharedDeck,
    SnippetItem,
    TypingSessionRecord,
)


@api_view(['GET'])
def health(request):
    return Response({'ok': True, 'backend': 'django', 'database': 'sqlite3'})


# ============================================================================
# 1. Server-Side AI Study Note & PDF Extractor
# ============================================================================
@api_view(['POST'])
def ai_extract_study(request):
    body = request.data if isinstance(request.data, dict) else {}
    target_mode = 'code' if body.get('targetMode') == 'code' else 'qa'
    preferred_language = sanitize_string(body.get('language'), 32) or 'Python'
    raw_text = sanitize_string(body.get('text'), 60_000).strip()
    file_base64 = (
        body.get('fileBase64').strip() if isinstance(body.get('fileBase64'), str) else ''
    )
    mime_type = (
        body.get('mimeType').strip() if isinstance(body.get('mimeType'), str) else ''
    )

    if not raw_text and not file_base64:
        return Response(
            {'error': 'Provide either study notes text or a PDF/text file.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if file_base64:
        if len(file_base64) > MAX_AI_BASE64_BYTES:
            return Response(
                {'error': 'Uploaded file exceeds the 8MB limit.'},
                status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            )
        if mime_type not in ALLOWED_AI_MIMES:
            return Response(
                {'error': 'Unsupported file type. Upload PDF, TXT, or MD files.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    parts: list[dict[str, Any]] = []
    if file_base64 and mime_type:
        parts.append({'inlineData': {'data': file_base64, 'mimeType': mime_type}})

    try:
        if target_mode == 'qa':
            prompt = '\n'.join(
                [
                    'Extract concise, high-value exam study Question & Answer pairs from the provided study material.',
                    'Rules:',
                    '- Generate between 3 and 8 focused exam Q&A pairs.',
                    '- Each answer should be 1-3 crisp, typing-friendly plain ASCII sentences (no markdown bullets, no emojis, no smart quotes).',
                    '- Provide a short descriptive title (max 60 chars).',
                    f'\nStudy Notes:\n{raw_text}' if raw_text else '',
                ]
            )
            parts.append({'text': prompt})
            schema = {
                'type': 'OBJECT',
                'properties': {
                    'title': {'type': 'STRING'},
                    'qaItems': {
                        'type': 'ARRAY',
                        'items': {
                            'type': 'OBJECT',
                            'properties': {
                                'question': {'type': 'STRING'},
                                'answer': {'type': 'STRING'},
                            },
                            'required': ['question', 'answer'],
                        },
                    },
                },
                'required': ['title', 'qaItems'],
            }
            parsed = call_gemini_extract(parts, schema)
            raw_items = parsed.get('qaItems') if isinstance(parsed.get('qaItems'), list) else []
            ts = now_ms()
            qa_items = []
            for idx, q in enumerate(raw_items):
                if not isinstance(q, dict):
                    continue
                q_str = sanitize_string(q.get('question'), 400).strip()
                a_str = sanitize_string(q.get('answer'), 1200).strip()
                if q_str and a_str:
                    qa_items.append(
                        {'id': f'ai_qa_{ts}_{idx}', 'question': q_str, 'answer': a_str}
                    )

            if not qa_items:
                return Response(
                    {'error': 'Could not extract Q&A pairs from this document.'},
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )

            return Response(
                {
                    'title': sanitize_string(parsed.get('title'), 80).strip()
                    or 'Extracted Exam Q&A Set',
                    'mode': 'qa',
                    'qaItems': qa_items,
                    'content': '\n'.join(item['answer'] for item in qa_items),
                }
            )

        prompt = '\n'.join(
            [
                f'Extract or synthesize a clean, self-contained {preferred_language} programming practice problem from the provided material.',
                'Rules:',
                '- Provide a concise problem statement (question).',
                '- Provide clean, idiomatic typing-friendly source code (8-28 lines, 2 or 4 space indentation, plain ASCII).',
                '- If using JavaScript or Python, include a short print/console.log call at the bottom so it produces real output when run.',
                '- Provide the exact expected stdout output.',
                f'\nSource Notes:\n{raw_text}' if raw_text else '',
            ]
        )
        parts.append({'text': prompt})
        schema = {
            'type': 'OBJECT',
            'properties': {
                'title': {'type': 'STRING'},
                'language': {'type': 'STRING'},
                'question': {'type': 'STRING'},
                'content': {'type': 'STRING'},
                'expectedOutput': {'type': 'STRING'},
            },
            'required': ['title', 'question', 'content', 'expectedOutput'],
        }
        parsed = call_gemini_extract(parts, schema)
        code_content = sanitize_string(parsed.get('content'), 12_000).strip()
        if not code_content:
            return Response(
                {'error': 'Could not extract a code snippet from this material.'},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        return Response(
            {
                'title': sanitize_string(parsed.get('title'), 80).strip()
                or f'{preferred_language} Study Snippet',
                'mode': 'code',
                'language': sanitize_string(parsed.get('language'), 32).strip()
                or preferred_language,
                'question': sanitize_string(parsed.get('question'), 600).strip(),
                'content': code_content,
                'expectedOutput': sanitize_string(parsed.get('expectedOutput'), 2000).strip(),
            }
        )
    except RuntimeError as err:
        if str(err) == 'MISSING_GEMINI_KEY':
            return Response(
                {
                    'error': 'AI study extraction requires a configured GEMINI_API_KEY on the server.'
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {
                'error': 'Failed to extract study content. Please verify the file or notes and try again.'
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    except Exception:
        return Response(
            {
                'error': 'Failed to extract study content. Please verify the file or notes and try again.'
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


# ============================================================================
# 2. SSRF-Safe GitHub Raw File Importer
# ============================================================================
@api_view(['POST'])
def github_import(request):
    body = request.data if isinstance(request.data, dict) else {}
    raw_url = sanitize_string(body.get('url'), 1024).strip()
    if not raw_url:
        return Response(
            {'error': 'Please enter a GitHub file URL.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        parsed = urllib.parse.urlparse(raw_url)
    except Exception:
        return Response({'error': 'Invalid URL format.'}, status=status.HTTP_400_BAD_REQUEST)

    if parsed.scheme != 'https' or not parsed.hostname:
        return Response(
            {'error': 'Only HTTPS GitHub URLs are permitted.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    host = parsed.hostname.lower()
    segments = [s for s in parsed.path.split('/') if s]
    if any(s in ('.', '..') for s in segments):
        return Response(
            {'error': 'Invalid GitHub file path.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if host == 'raw.githubusercontent.com':
        if len(segments) < 4:
            return Response(
                {'error': 'Invalid raw GitHub file path.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        target_url = f"https://raw.githubusercontent.com/{'/'.join(segments)}"
    elif host in ('github.com', 'www.github.com'):
        if len(segments) < 5 or segments[2] != 'blob':
            return Response(
                {
                    'error': 'Paste a direct GitHub file URL (e.g., https://github.com/owner/repo/blob/main/file.ts).'
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        owner, repo, _, branch, *file_path = segments
        encoded_path = '/'.join(urllib.parse.quote(seg, safe='') for seg in file_path)
        target_url = (
            f'https://raw.githubusercontent.com/{urllib.parse.quote(owner, safe="")}/'
            f'{urllib.parse.quote(repo, safe="")}/{urllib.parse.quote(branch, safe="")}/{encoded_path}'
        )
    else:
        return Response(
            {'error': 'Only github.com and raw.githubusercontent.com URLs are supported.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        code_status, headers, raw_bytes = http_get_no_redirect(
            target_url,
            {'Accept': 'text/plain', 'User-Agent': 'TypeBench-GitHub-Importer'},
        )
    except Exception:
        return Response(
            {'error': 'Failed to fetch source file from GitHub.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if 300 <= code_status < 400:
        return Response(
            {'error': 'Redirects are blocked for security. Use the direct file URL.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if code_status >= 400:
        return Response(
            {
                'error': 'GitHub file not found or repository is private.'
                if code_status == 404
                else 'Unable to fetch file from GitHub.'
            },
            status=status.HTTP_404_NOT_FOUND
            if code_status == 404
            else status.HTTP_502_BAD_GATEWAY,
        )

    if len(raw_bytes) > MAX_GITHUB_BYTES:
        return Response(
            {'error': 'File is larger than 64KB. Choose a smaller source file.'},
            status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )

    text = raw_bytes.decode('utf-8', errors='replace')
    file_name = urllib.parse.unquote(target_url.rsplit('/', 1)[-1] or 'github-snippet')
    ext = file_name.rsplit('.', 1)[-1].lower() if '.' in file_name else ''
    language = EXT_TO_LANGUAGE.get(ext, 'Custom')
    trimmed_lines = '\n'.join(text.replace('\r\n', '\n').split('\n')[:80]).strip()

    return Response(
        {
            'title': file_name[:80],
            'content': trimmed_lines,
            'language': language,
        }
    )


# ============================================================================
# 3. Shareable Study Decks (Database-Backed)
# ============================================================================
@api_view(['POST'])
def create_deck(request):
    body = request.data if isinstance(request.data, dict) else {}
    mode = body.get('mode') if body.get('mode') in ('code', 'qa', 'text') else None
    content = sanitize_string(body.get('content'), 40_000)
    title = sanitize_string(body.get('title'), 120).strip() or 'Shared Study Deck'

    if not mode or len(content.strip()) < 2:
        return Response({'error': 'Invalid deck content.'}, status=status.HTTP_400_BAD_REQUEST)

    qa_items = None
    if mode == 'qa' and isinstance(body.get('qaItems'), list):
        qa_items = []
        for idx, q in enumerate(body['qaItems'][:50]):
            if not isinstance(q, dict):
                continue
            q_str = sanitize_string(q.get('question'), 600).strip()
            a_str = sanitize_string(q.get('answer'), 2000).strip()
            if q_str and a_str:
                qa_items.append(
                    {'id': f'shared_qa_{idx}', 'question': q_str, 'answer': a_str}
                )

    deck_id = secrets.token_urlsafe(6)
    language = (
        sanitize_string(body.get('language'), 32) or 'Custom'
        if mode == 'code'
        else None
    )
    question = (
        sanitize_string(body.get('question'), 1000).strip() or None
        if mode == 'code'
        else None
    )
    expected_output = (
        sanitize_string(body.get('expectedOutput'), 4000).strip() or None
        if mode == 'code'
        else None
    )

    if len(content.encode('utf-8')) > MAX_DECK_BYTES:
        return Response(
            {'error': 'Deck exceeds 128KB share limit.'},
            status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )

    deck = SharedDeck.objects.create(
        id=deck_id,
        title=title,
        content=content,
        mode=mode,
        language=language,
        question=question,
        expected_output=expected_output,
        qa_items=qa_items,
        created_at=now_ms(),
    )
    return Response({'id': deck.id, 'deck': deck.to_frontend_dict()}, status=status.HTTP_201_CREATED)


@api_view(['GET'])
def get_deck(request, deck_id: str):
    if not DECK_ID_REGEX.match(deck_id):
        return Response({'error': 'Invalid deck ID.'}, status=status.HTTP_400_BAD_REQUEST)
    deck = SharedDeck.objects.filter(id=deck_id).first()
    if not deck:
        return Response({'error': 'Shared deck not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'deck': deck.to_frontend_dict()})


# ============================================================================
# 4. Account Authentication & User Progress (SQLite Database)
# ============================================================================
@api_view(['POST'])
def auth_register(request):
    body = request.data if isinstance(request.data, dict) else {}
    email = sanitize_string(body.get('email'), 120).strip().lower()
    password = body.get('password') if isinstance(body.get('password'), str) else ''
    display_name = (
        sanitize_string(body.get('displayName'), 36).strip()
        or (email.split('@')[0] if '@' in email else '')
        or 'Typist'
    )

    if not EMAIL_REGEX.match(email):
        return Response(
            {'error': 'Please enter a valid email address.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if len(password) < 6 or len(password) > 128:
        return Response(
            {'error': 'Password must be between 6 and 128 characters.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if AccountUser.objects.filter(email=email).exists():
        return Response(
            {'error': 'An account with this email already exists. Please sign in.'},
            status=status.HTTP_409_CONFLICT,
        )

    raw_dsa = body.get('completedDsaIds')
    initial_dsa = (
        list(
            dict.fromkeys(
                x[:64] for x in raw_dsa[:500] if isinstance(x, str) and x.strip()
            )
        )
        if isinstance(raw_dsa, list)
        else []
    )

    with transaction.atomic():
        user = AccountUser.objects.create(
            id=f'usr_{secrets.token_hex(8)}',
            email=email,
            display_name=display_name,
            password_hash=make_password(password),
            completed_dsa_ids=initial_dsa,
            created_at=now_ms(),
        )
        client_id = get_client_id(request)
        merge_guest_workspace_into_user(client_id, user)
        user.refresh_from_db()
        token = create_auth_token(user)

    resp = Response(
        {'token': token, 'user': user.to_public_dict()},
        status=status.HTTP_201_CREATED,
    )
    resp.set_cookie(
        'tb_auth_token',
        token,
        max_age=7 * 24 * 60 * 60,
        httponly=True,
        samesite='Lax',
        path='/',
    )
    return resp


@api_view(['POST'])
def auth_login(request):
    body = request.data if isinstance(request.data, dict) else {}
    email = sanitize_string(body.get('email'), 120).strip().lower()
    password = body.get('password') if isinstance(body.get('password'), str) else ''

    if not email or not password:
        return Response(
            {'error': 'Email and password are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = AccountUser.objects.filter(email=email).first()
    if not user or not check_password(password, user.password_hash):
        return Response(
            {'error': 'Invalid email or password.'},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    # Load only this user's own workspace; do not merge browser guest data into existing accounts
    get_or_create_workspace_for_user(user)
    user.refresh_from_db()
    token = create_auth_token(user)
    resp = Response({'token': token, 'user': user.to_public_dict()})
    resp.set_cookie(
        'tb_auth_token',
        token,
        max_age=7 * 24 * 60 * 60,
        httponly=True,
        samesite='Lax',
        path='/',
    )
    return resp


@api_view(['GET'])
def auth_me(request):
    user = get_authenticated_user(request)
    if not user:
        return Response({'error': 'Not authenticated.'}, status=status.HTTP_401_UNAUTHORIZED)
    return Response({'user': user.to_public_dict()})


@api_view(['POST'])
def auth_logout(request):
    token = extract_bearer_token(request)
    if token:
        AuthToken.objects.filter(token=token).update(revoked=True)
    resp = Response({'ok': True})
    resp.delete_cookie('tb_auth_token', path='/')
    resp.delete_cookie('tb_client_id', path='/')
    return resp


@api_view(['POST'])
def auth_dsa_progress(request):
    user = get_authenticated_user(request)
    if not user:
        return Response(
            {'error': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED
        )

    body = request.data if isinstance(request.data, dict) else {}
    raw_ids = body.get('completedDsaIds')
    if not isinstance(raw_ids, list):
        return Response(
            {'error': 'completedDsaIds must be an array.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    clean_ids = [x[:64] for x in raw_ids[:500] if isinstance(x, str) and x.strip()]
    merged = list(dict.fromkeys(list(user.completed_dsa_ids or []) + clean_ids))
    user.completed_dsa_ids = merged
    user.save(update_fields=['completed_dsa_ids'])

    ws = getattr(user, 'workspace', None)
    if ws:
        ws.completed_dsa_ids = merged
        ws.updated_at = now_ms()
        ws.save(update_fields=['completed_dsa_ids', 'updated_at'])

    return Response({'user': user.to_public_dict()})


# ============================================================================
# 5. Allowlisted 5-Repo GitHub DSA Problem Explorer
# ============================================================================
@api_view(['GET'])
def dsa_repo_files(request, repo_key: str):
    repo_cfg = ALLOWLISTED_DSA_REPOS.get(repo_key)
    if not repo_cfg:
        return Response(
            {'error': 'Unknown DSA repository key.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    base_path = f"/{repo_cfg['subPath']}" if repo_cfg.get('subPath') else ''
    api_url = (
        f"https://api.github.com/repos/{repo_cfg['owner']}/{repo_cfg['repo']}/contents{base_path}"
    )
    try:
        code_status, _, raw_bytes = http_get_no_redirect(
            api_url,
            {
                'Accept': 'application/vnd.github+json',
                'User-Agent': 'TypeBench-DSA-Explorer',
            },
        )
    except Exception:
        return Response(
            {'error': 'Failed to browse GitHub DSA repository.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if code_status >= 400:
        return Response(
            {'error': 'GitHub API rate limit or network error.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    import json

    entries = json.loads(raw_bytes.decode('utf-8', errors='replace'))
    if not isinstance(entries, list):
        return Response({'files': []})

    items = []
    for e in entries:
        if not isinstance(e, dict):
            continue
        name = str(e.get('name', ''))
        if not name or name.startswith('.') or name.lower() == 'readme.md':
            continue
        etype = e.get('type')
        if etype == 'file' or (repo_key == 'withaarzoo' and etype == 'dir'):
            items.append(
                {
                    'name': name,
                    'path': e.get('path', ''),
                    'type': etype,
                    'category': infer_dsa_algorithm_category(name),
                }
            )
            if len(items) >= 60:
                break

    return Response({'repo': f"{repo_cfg['owner']}/{repo_cfg['repo']}", 'files': items})


@api_view(['POST'])
def dsa_repo_load(request, repo_key: str):
    repo_cfg = ALLOWLISTED_DSA_REPOS.get(repo_key)
    if not repo_cfg:
        return Response(
            {'error': 'Unknown DSA repository key.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    body = request.data if isinstance(request.data, dict) else {}
    file_path = sanitize_string(body.get('filePath'), 300).strip()
    is_dir_entry = bool(body.get('isDir'))

    if not file_path or '..' in file_path or file_path.startswith('/'):
        return Response(
            {'error': 'Invalid repository file path.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    safe_segments = [s for s in file_path.split('/') if s]
    if any(s in ('.', '..') for s in safe_segments):
        return Response(
            {'error': 'Invalid path segment.'}, status=status.HTTP_400_BAD_REQUEST
        )

    target_raw_path = '/'.join(urllib.parse.quote(s, safe='') for s in safe_segments)
    resolved_file_name = safe_segments[-1] if safe_segments else 'Solution'

    if is_dir_entry and repo_key == 'withaarzoo':
        code_dir_url = (
            f"https://api.github.com/repos/{repo_cfg['owner']}/{repo_cfg['repo']}"
            f"/contents/{target_raw_path}/Code"
        )
        try:
            dir_status, _, dir_bytes = http_get_no_redirect(
                code_dir_url,
                {
                    'Accept': 'application/vnd.github+json',
                    'User-Agent': 'TypeBench-DSA-Explorer',
                },
            )
        except Exception:
            return Response(
                {'error': 'No Code folder found for this problem.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if dir_status >= 400:
            return Response(
                {'error': 'No Code folder found for this problem.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        import json

        code_files = json.loads(dir_bytes.decode('utf-8', errors='replace'))
        pick = None
        if isinstance(code_files, list) and code_files:
            pick = next(
                (
                    f
                    for f in code_files
                    if isinstance(f, dict)
                    and re.search(r'\.(cpp|py|js|ts|java)$', str(f.get('name', '')), re.I)
                ),
                code_files[0],
            )
        if not isinstance(pick, dict):
            return Response(
                {'error': 'No source code file found in problem folder.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        target_raw_path = '/'.join(
            urllib.parse.quote(s, safe='')
            for s in str(pick.get('path', '')).split('/')
            if s
        )
        resolved_file_name = str(pick.get('name', resolved_file_name))

    raw_url = (
        f"https://raw.githubusercontent.com/{repo_cfg['owner']}/"
        f"{repo_cfg['repo']}/{repo_cfg['branch']}/{target_raw_path}"
    )
    try:
        raw_status, _, raw_bytes = http_get_no_redirect(
            raw_url, {'Accept': 'text/plain', 'User-Agent': 'TypeBench-DSA-Explorer'}
        )
    except Exception:
        return Response(
            {'error': 'Failed to load problem code from GitHub.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    if raw_status >= 400:
        return Response(
            {'error': 'Could not load source code from GitHub repository.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    if len(raw_bytes) > MAX_GITHUB_BYTES:
        return Response(
            {'error': 'File exceeds 64KB limit.'},
            status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        )

    code_text = raw_bytes.decode('utf-8', errors='replace')
    ext = resolved_file_name.rsplit('.', 1)[-1].lower() if '.' in resolved_file_name else ''
    language = EXT_TO_LANGUAGE.get(ext, 'C++')
    if not ext:
        if re.search(r'\bdef\s+\w+\(', code_text):
            language = 'Python'
        elif re.search(r'\bfunction\s+\w+|const\s+\w+\s*=', code_text):
            language = 'JavaScript'
        else:
            language = 'C++'

    clean_code = '\n'.join(code_text.replace('\r\n', '\n').split('\n')[:60]).strip()
    display_title = re.sub(
        r'\.(cpp|py|js|ts|java)$', '', safe_segments[-1], flags=re.I
    )
    display_title = re.sub(r'^CS_\d+_', '', display_title).replace('_', ' ')

    return Response(
        {
            'title': display_title[:80],
            'code': clean_code,
            'language': language,
            'category': infer_dsa_algorithm_category(display_title),
            'sourceRepoName': f"{repo_cfg['owner']}/{repo_cfg['repo']}",
            'sourceFile': file_path,
            'question': f'Implement and trace the solution for "{display_title}" from {repo_cfg["owner"]}/{repo_cfg["repo"]}.',
            'expectedOutput': f'Verified solution for {display_title} ({language}).',
            'answerExplanation': (
                f'Imported directly from {repo_cfg["owner"]}/{repo_cfg["repo"]} ({file_path}). '
                'Complete typing with 0 errors to unlock the next sequential problem.'
            ),
        }
    )


# ============================================================================
# 6. Database-Backed Workspace APIs (Snippets, Results, Settings, Profile, DSA)
# ============================================================================
@api_view(['GET'])
def workspace_bootstrap(request):
    workspace, user = resolve_workspace(request)
    resp = Response(workspace_to_payload(workspace, user))
    generated_cid = getattr(request, '_generated_client_id', None)
    if user is None and generated_cid:
        resp.set_cookie(
            'tb_client_id',
            generated_cid,
            max_age=30 * 24 * 60 * 60,
            httponly=True,
            samesite='Lax',
            path='/',
        )
    return resp


@api_view(['POST'])
def workspace_create_snippet(request):
    workspace, _ = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}

    mode = body.get('mode') if body.get('mode') in ('code', 'text', 'qa') else None
    content = sanitize_string(body.get('content'), 60_000)
    if not mode or len(content.strip()) < 1:
        return Response(
            {'error': 'Valid mode and content are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    qa_items = None
    if mode == 'qa' and isinstance(body.get('qaItems'), list):
        qa_items = []
        for idx, q in enumerate(body['qaItems'][:100]):
            if not isinstance(q, dict):
                continue
            q_str = sanitize_string(q.get('question'), 1000).strip()
            a_str = sanitize_string(q.get('answer'), 4000).strip()
            if q_str and a_str:
                qa_items.append(
                    {
                        'id': sanitize_string(q.get('id'), 64) or f'qa_{now_ms()}_{idx}',
                        'question': q_str,
                        'answer': a_str,
                    }
                )

    language = sanitize_string(body.get('language'), 32) or 'Custom' if mode == 'code' else None
    question = sanitize_string(body.get('question'), 2000).strip() or None if mode == 'code' else None
    expected_output = (
        sanitize_string(body.get('expectedOutput'), 4000).strip() or None
        if mode == 'code'
        else None
    )
    raw_title = sanitize_string(body.get('title'), 200).strip()
    title = raw_title or derive_snippet_title(content, mode, language, qa_items, question)

    ts = now_ms()
    client_id = sanitize_string(body.get('id'), 120).strip()
    if not client_id or not CLIENT_ID_REGEX.match(client_id):
        client_id = f'item_{ts}_{secrets.token_hex(3)}'

    item, _ = SnippetItem.objects.update_or_create(
        workspace=workspace,
        client_id=client_id,
        defaults={
            'title': title,
            'content': content,
            'mode': mode,
            'language': language,
            'question': question,
            'expected_output': expected_output,
            'qa_items': qa_items,
            'created_at': ts,
            'last_practiced_at': ts,
            'source_tag': sanitize_string(body.get('sourceTag'), 120).strip() or None,
            'dsa_problem_id': sanitize_string(body.get('dsaProblemId'), 120).strip() or None,
            'dsa_category': sanitize_string(body.get('dsaCategory'), 120).strip() or None,
        },
    )
    return Response({'item': item.to_frontend_dict()}, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
def workspace_snippet_detail(request, snippet_id: str):
    workspace, _ = resolve_workspace(request)
    snippet = SnippetItem.objects.filter(workspace=workspace, client_id=snippet_id).first()
    if not snippet:
        return Response({'error': 'Snippet not found.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'DELETE':
        snippet.delete()
        return Response({'ok': True})

    body = request.data if isinstance(request.data, dict) else {}
    ts = now_ms()

    if body.get('touchOnly') is True:
        snippet.last_practiced_at = ts
        snippet.save(update_fields=['last_practiced_at'])
        return Response({'item': snippet.to_frontend_dict()})

    mode = body.get('mode') if body.get('mode') in ('code', 'text', 'qa') else snippet.mode
    content = (
        sanitize_string(body.get('content'), 60_000)
        if 'content' in body
        else snippet.content
    )
    if len(content.strip()) < 1:
        return Response({'error': 'Content cannot be empty.'}, status=status.HTTP_400_BAD_REQUEST)

    qa_items = snippet.qa_items
    if mode == 'qa' and isinstance(body.get('qaItems'), list):
        qa_items = []
        for idx, q in enumerate(body['qaItems'][:100]):
            if not isinstance(q, dict):
                continue
            q_str = sanitize_string(q.get('question'), 1000).strip()
            a_str = sanitize_string(q.get('answer'), 4000).strip()
            if q_str and a_str:
                qa_items.append(
                    {
                        'id': sanitize_string(q.get('id'), 64) or f'qa_{ts}_{idx}',
                        'question': q_str,
                        'answer': a_str,
                    }
                )
    elif mode != 'qa':
        qa_items = None

    language = (
        sanitize_string(body.get('language'), 32) or 'Custom'
        if mode == 'code'
        else None
    )
    question = (
        sanitize_string(body.get('question'), 2000).strip() or None
        if mode == 'code'
        else None
    )
    expected_output = (
        sanitize_string(body.get('expectedOutput'), 4000).strip() or None
        if mode == 'code'
        else None
    )
    raw_title = sanitize_string(body.get('title'), 200).strip() if 'title' in body else snippet.title
    title = raw_title or derive_snippet_title(content, mode, language, qa_items, question)

    snippet.title = title
    snippet.content = content
    snippet.mode = mode
    snippet.language = language
    snippet.question = question
    snippet.expected_output = expected_output
    snippet.qa_items = qa_items
    snippet.last_practiced_at = ts
    snippet.save()
    return Response({'item': snippet.to_frontend_dict()})


@api_view(['POST'])
def workspace_clear_snippets(request):
    workspace, _ = resolve_workspace(request)
    workspace.snippets.all().delete()
    return Response({'ok': True})


@api_view(['POST'])
@transaction.atomic
def workspace_record_result(request, snippet_id: str):
    workspace, user = resolve_workspace(request)
    snippet = SnippetItem.objects.filter(workspace=workspace, client_id=snippet_id).first()
    if not snippet:
        return Response({'error': 'Snippet not found.'}, status=status.HTTP_404_NOT_FOUND)

    body = request.data if isinstance(request.data, dict) else {}
    result = body.get('result') if isinstance(body.get('result'), dict) else None
    if not result:
        return Response({'error': 'Result payload is required.'}, status=status.HTTP_400_BAD_REQUEST)

    ts = now_ms()
    wpm = float(result.get('wpm') or 0)
    raw_wpm = float(result.get('rawWpm') or wpm)
    cpm = float(result.get('cpm') or 0)
    accuracy = float(result.get('accuracy') or 0)
    net_accuracy = float(result.get('netAccuracy') or accuracy)
    consistency = float(result.get('consistency') or 0)
    duration_sec = float(result.get('durationSec') or 0)
    char_stats = result.get('charStats') if isinstance(result.get('charStats'), dict) else {}
    incorrect_count = int(char_stats.get('incorrect') or 0)

    # Save normalized TypingSessionRecord row in SQLite
    TypingSessionRecord.objects.create(
        result_id=sanitize_string(result.get('id'), 128) or f'res_{ts}',
        workspace=workspace,
        snippet=snippet,
        snippet_title=snippet.title[:200],
        mode=snippet.mode,
        completed_at=int(result.get('completedAt') or ts),
        wpm=wpm,
        raw_wpm=raw_wpm,
        cpm=cpm,
        accuracy=accuracy,
        net_accuracy=net_accuracy,
        consistency=consistency,
        duration_sec=duration_sec,
        char_stats=char_stats,
        avg_latency_ms=float(result.get('avgLatencyMs') or 0),
        fastest_latency_ms=float(result.get('fastestLatencyMs') or 0),
        slowest_latency_ms=float(result.get('slowestLatencyMs') or 0),
        samples=result.get('samples') if isinstance(result.get('samples'), list) else [],
        weak_keys=result.get('weakKeys') if isinstance(result.get('weakKeys'), list) else [],
        qa_breakdown=result.get('qaBreakdown') if isinstance(result.get('qaBreakdown'), list) else None,
        recall_level=sanitize_string(result.get('recallLevel'), 16) or 'full',
    )

    # Update SnippetItem aggregates + SRS schedule
    srs = compute_next_srs_schedule(snippet, accuracy, incorrect_count)
    snippet.last_practiced_at = ts
    snippet.attempts = (snippet.attempts or 0) + 1
    snippet.best_wpm = wpm if snippet.best_wpm is None else max(snippet.best_wpm, wpm)
    snippet.best_accuracy = (
        accuracy if snippet.best_accuracy is None else max(snippet.best_accuracy, accuracy)
    )
    snippet.last_result = result
    snippet.recent_results = ([result] + list(snippet.recent_results or []))[:15]
    snippet.srs_interval_days = srs['srsIntervalDays']
    snippet.srs_next_review_at = srs['srsNextReviewAt']
    snippet.srs_stage = srs['srsStage']
    snippet.srs_streak = srs['srsStreak']
    snippet.save()

    # Update dailyLogs & sessionHistory on WorkspaceProfile
    raw_date_key = sanitize_string(body.get('dateKey'), 16).strip()
    date_key = raw_date_key if re.match(r'^\d{4}-\d{2}-\d{2}$', raw_date_key) else to_date_key(ts)
    daily_logs = dict(workspace.daily_logs or {})
    existing = daily_logs.get(date_key) if isinstance(daily_logs.get(date_key), dict) else None
    prev_sessions = int(existing.get('sessions', 0)) if existing else 0
    next_sessions = prev_sessions + 1
    next_avg_wpm = (
        (float(existing.get('avgWpm', 0)) * prev_sessions + wpm) / next_sessions
        if existing
        else wpm
    )
    next_avg_acc = (
        (float(existing.get('avgAccuracy', 0)) * prev_sessions + accuracy) / next_sessions
        if existing
        else accuracy
    )
    daily_logs[date_key] = {
        'date': date_key,
        'sessions': next_sessions,
        'totalSeconds': (int(existing.get('totalSeconds', 0)) if existing else 0) + round(duration_sec),
        'avgWpm': round(next_avg_wpm * 10) / 10,
        'bestWpm': max(int(existing.get('bestWpm', 0)) if existing else 0, round(wpm)),
        'avgAccuracy': round(next_avg_acc * 10) / 10,
    }

    session_history = list(workspace.session_history or [])
    session_history.append(
        {
            'timestamp': ts,
            'wpm': round(wpm),
            'accuracy': round(accuracy * 10) / 10,
            'mode': snippet.mode,
            'durationSec': round(duration_sec),
            'title': snippet.title,
        }
    )
    workspace.daily_logs = daily_logs
    workspace.session_history = session_history[-120:]

    # Also unlock DSA problem if completed cleanly
    completed_dsa_id = sanitize_string(body.get('completedDsaId'), 128).strip()
    if completed_dsa_id:
        ws_dsa = list(dict.fromkeys(list(workspace.completed_dsa_ids or []) + [completed_dsa_id]))
        workspace.completed_dsa_ids = ws_dsa
        if user:
            u_dsa = list(dict.fromkeys(list(user.completed_dsa_ids or []) + [completed_dsa_id]))
            user.completed_dsa_ids = u_dsa
            user.save(update_fields=['completed_dsa_ids'])

    # Clear in-progress typing draft if it belongs to the completed snippet
    cur_resume = normalize_resume_state(workspace.resume_state)
    draft = cur_resume.get('typingDraft')
    if isinstance(draft, dict) and draft.get('itemId') == snippet.client_id:
        cur_resume['typingDraft'] = None
        workspace.resume_state = cur_resume

    workspace.updated_at = ts
    workspace.save()

    return Response(
        {
            'item': snippet.to_frontend_dict(),
            'profile': {
                'displayName': user.display_name if user else workspace.display_name,
                'dailyGoalSessions': workspace.daily_goal_sessions,
                'plan': workspace.plan,
                'dailyLogs': workspace.daily_logs,
                'sessionHistory': workspace.session_history,
            },
            'completedDsaIds': (
                list(user.completed_dsa_ids or []) if user else list(workspace.completed_dsa_ids or [])
            ),
        }
    )


@api_view(['PATCH'])
def workspace_update_settings(request):
    workspace, _ = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}
    current = normalize_settings(workspace.settings)
    current.update(body)
    workspace.settings = normalize_settings(current)
    workspace.updated_at = now_ms()
    workspace.save(update_fields=['settings', 'updated_at'])
    return Response({'settings': workspace.settings})


@api_view(['PATCH'])
def workspace_update_profile(request):
    workspace, user = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}

    if 'displayName' in body:
        name = sanitize_string(body.get('displayName'), 36).strip() or 'Typist'
        workspace.display_name = name
        if user:
            user.display_name = name
            user.save(update_fields=['display_name'])

    if 'dailyGoalSessions' in body:
        try:
            goal = int(body.get('dailyGoalSessions'))
        except (TypeError, ValueError):
            goal = workspace.daily_goal_sessions
        workspace.daily_goal_sessions = max(1, min(50, goal))

    if body.get('plan') in ('free', 'pro'):
        workspace.plan = body['plan']

    workspace.updated_at = now_ms()
    workspace.save()

    return Response(
        {
            'profile': {
                'displayName': user.display_name if user else workspace.display_name,
                'dailyGoalSessions': workspace.daily_goal_sessions,
                'plan': workspace.plan,
                'dailyLogs': workspace.daily_logs or {},
                'sessionHistory': list(workspace.session_history or []),
            },
            'user': user.to_public_dict() if user else None,
        }
    )


@api_view(['GET', 'PATCH'])
def workspace_update_state(request):
    workspace, _ = resolve_workspace(request)
    if request.method == 'GET':
        return Response({'resumeState': normalize_resume_state(workspace.resume_state)})

    body = request.data if isinstance(request.data, dict) else {}
    current = normalize_resume_state(workspace.resume_state)
    for key in (
        'view',
        'activeItemId',
        'activeResultId',
        'activeDsaCategory',
        'activeDsaPage',
        'activeDsaProblemId',
        'activeDsaStep',
        'typingDraft',
    ):
        if key in body:
            current[key] = body[key]

    workspace.resume_state = normalize_resume_state(current)
    workspace.updated_at = now_ms()
    workspace.save(update_fields=['resume_state', 'updated_at'])
    return Response({'resumeState': workspace.resume_state})


@api_view(['POST', 'DELETE'])
def workspace_custom_dsa_categories(request):
    workspace, _ = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}

    if request.method == 'DELETE':
        name = (
            sanitize_string(request.query_params.get('name'), 120).strip()
            or sanitize_string(body.get('name'), 120).strip()
        )
        if not name:
            return Response(
                {'error': 'Category name is required.'}, status=status.HTTP_400_BAD_REQUEST
            )
        workspace.custom_dsa_categories = [
            c for c in (workspace.custom_dsa_categories or []) if c != name
        ]
        workspace.custom_dsa_problems.filter(category=name).delete()
        workspace.updated_at = now_ms()
        workspace.save(update_fields=['custom_dsa_categories', 'updated_at'])
        return Response(
            {
                'customDsaCategories': workspace.custom_dsa_categories,
                'customDsaProblems': [
                    p.to_frontend_dict() for p in workspace.custom_dsa_problems.all()
                ],
            }
        )

    name = sanitize_string(body.get('name'), 120).strip()
    if not name:
        return Response(
            {'error': 'Category name is required.'}, status=status.HTTP_400_BAD_REQUEST
        )
    cats = list(workspace.custom_dsa_categories or [])
    if not any(c.lower() == name.lower() for c in cats):
        cats.append(name)
        workspace.custom_dsa_categories = cats
        workspace.updated_at = now_ms()
        workspace.save(update_fields=['custom_dsa_categories', 'updated_at'])
    return Response({'customDsaCategories': cats}, status=status.HTTP_201_CREATED)


@api_view(['POST'])
def workspace_create_custom_dsa_problem(request):
    workspace, _ = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}

    title = sanitize_string(body.get('title'), 200).strip()
    code = sanitize_string(body.get('code'), 40_000).strip()
    category = sanitize_string(body.get('category'), 120).strip()
    if not title or not code or not category:
        return Response(
            {'error': 'Category, title, and code are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    ts = now_ms()
    client_id = sanitize_string(body.get('id'), 128).strip()
    if not client_id or not CLIENT_ID_REGEX.match(client_id):
        client_id = f'dsa_custom_{ts}_{secrets.token_hex(3)}'

    difficulty = body.get('difficulty') if body.get('difficulty') in ('Easy', 'Medium', 'Hard') else 'Medium'
    problem, created = CustomDsaProblem.objects.get_or_create(
        workspace=workspace,
        client_id=client_id,
        defaults={
            'order': int(body.get('order') or 1),
            'category': category,
            'title': title,
            'difficulty': difficulty,
            'language': sanitize_string(body.get('language'), 32) or 'C++',
            'source_repo': sanitize_string(body.get('sourceRepo'), 32) or 'custom',
            'source_repo_name': sanitize_string(body.get('sourceRepoName'), 120)
            or 'Custom Algorithm',
            'source_file': sanitize_string(body.get('sourceFile'), 200) or title,
            'question': sanitize_string(body.get('question'), 2000).strip()
            or f'Implement {title} cleanly with 0 errors.',
            'code': code,
            'expected_output': sanitize_string(body.get('expectedOutput'), 4000).strip()
            or 'Verified output.',
            'answer_explanation': sanitize_string(body.get('answerExplanation'), 4000).strip()
            or 'Custom problem added to your algorithm sequence.',
            'time_complexity': sanitize_string(body.get('timeComplexity'), 64).strip() or 'O(n)',
            'space_complexity': sanitize_string(body.get('spaceComplexity'), 64).strip() or 'O(1)',
            'created_at': ts,
        },
    )
    return Response(
        {'problem': problem.to_frontend_dict()},
        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
    )


@api_view(['DELETE'])
def workspace_delete_custom_dsa_problem(request, problem_id: str):
    workspace, _ = resolve_workspace(request)
    deleted, _ = CustomDsaProblem.objects.filter(
        workspace=workspace, client_id=problem_id
    ).delete()
    if not deleted:
        return Response({'error': 'Custom DSA problem not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'ok': True})


@api_view(['POST'])
def workspace_complete_dsa(request):
    workspace, user = resolve_workspace(request)
    body = request.data if isinstance(request.data, dict) else {}
    dsa_id = sanitize_string(body.get('dsaId'), 128).strip()
    if not dsa_id:
        return Response({'error': 'dsaId is required.'}, status=status.HTTP_400_BAD_REQUEST)

    merged_ws = list(dict.fromkeys(list(workspace.completed_dsa_ids or []) + [dsa_id]))
    workspace.completed_dsa_ids = merged_ws
    workspace.updated_at = now_ms()
    workspace.save(update_fields=['completed_dsa_ids', 'updated_at'])

    if user:
        merged_user = list(dict.fromkeys(list(user.completed_dsa_ids or []) + [dsa_id]))
        user.completed_dsa_ids = merged_user
        user.save(update_fields=['completed_dsa_ids'])
        return Response({'completedDsaIds': merged_user, 'user': user.to_public_dict()})

    return Response({'completedDsaIds': merged_ws, 'user': None})
