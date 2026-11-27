import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client, TestCase

from .models import (
    AccountUser,
    CustomDsaProblem,
    SharedDeck,
    SnippetItem,
    TypingSessionRecord,
    WorkspaceProfile,
)


class TypeBenchApiTests(TestCase):
    def setUp(self):
        self.client = Client()
        self.guest_headers = {'HTTP_X_CLIENT_ID': 'test_client_001'}

    def test_health_endpoint(self):
        res = self.client.get('/api/health')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['ok'], True)
        self.assertEqual(res.json()['backend'], 'django')

    def test_root_returns_api_status_when_dist_missing(self):
        with patch('typebench_backend.urls.Path.is_file', return_value=False):
            res = self.client.get('/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['ok'], True)
        self.assertEqual(res.json()['backend'], 'django')

    def test_ensure_superuser_is_idempotent(self):
        User = get_user_model()
        with patch.dict(
            'os.environ',
            {
                'DJANGO_SUPERUSER_EMAIL': 'admin-test@example.com',
                'DJANGO_SUPERUSER_PASSWORD': 'test-only-password-123',
            },
            clear=False,
        ):
            call_command('ensure_superuser')
            call_command('ensure_superuser')
        user = User.objects.get(username='admin-test@example.com')
        self.assertTrue(user.is_superuser)
        self.assertTrue(user.is_staff)
        self.assertEqual(user.email, 'admin-test@example.com')

    def test_guest_workspace_crud_and_typing_result_persistence(self):
        # 1. Bootstrap seeds starters once
        boot = self.client.get('/api/workspace', **self.guest_headers)
        self.assertEqual(boot.status_code, 200)
        data = boot.json()
        self.assertEqual(len(data['history']), 3)
        self.assertEqual(data['settings']['theme'], 'serika')

        # 2. Create snippet
        create_res = self.client.post(
            '/api/workspace/snippets',
            data=json.dumps({
                'title': 'Python Fibonacci',
                'content': 'def fib(n):\n    return n if n < 2 else fib(n-1) + fib(n-2)\nprint(fib(6))',
                'mode': 'code',
                'language': 'Python',
                'question': 'Compute fib(6)',
                'expectedOutput': '8',
            }),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(create_res.status_code, 201)
        snippet_id = create_res.json()['item']['id']
        self.assertTrue(SnippetItem.objects.filter(client_id=snippet_id).exists())

        # 3. Record typing result -> stores TypingSessionRecord, updates SRS + dailyLogs
        result_payload = {
            'dateKey': '2026-11-27',
            'result': {
                'id': 'res_123',
                'completedAt': 1795700000000,
                'wpm': 84.5,
                'rawWpm': 88.0,
                'cpm': 422,
                'accuracy': 98.2,
                'netAccuracy': 98.2,
                'consistency': 91.0,
                'durationSec': 18.4,
                'charStats': {
                    'correct': 64,
                    'incorrect': 0,
                    'corrected': 1,
                    'missed': 0,
                    'totalKeystrokes': 65,
                    'correctKeystrokes': 64,
                    'incorrectKeystrokes': 1,
                    'backspaces': 1,
                },
                'avgLatencyMs': 142,
                'fastestLatencyMs': 80,
                'slowestLatencyMs': 240,
                'samples': [],
                'weakKeys': [],
                'finalCharStates': [],
                'finalTypedChars': [],
                'recallLevel': 'full',
            },
        }
        rec_res = self.client.post(
            f'/api/workspace/snippets/{snippet_id}/results',
            data=json.dumps(result_payload),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(rec_res.status_code, 200)
        rec_data = rec_res.json()
        self.assertEqual(rec_data['item']['attempts'], 1)
        self.assertEqual(rec_data['item']['srsStage'], 'review')
        self.assertEqual(rec_data['item']['srsIntervalDays'], 3)
        self.assertEqual(rec_data['profile']['dailyLogs']['2026-11-27']['sessions'], 1)
        self.assertEqual(TypingSessionRecord.objects.filter(result_id='res_123').count(), 1)

        # 4. Update settings & profile
        set_res = self.client.patch(
            '/api/workspace/settings',
            data=json.dumps({'theme': 'nord', 'soundProfile': 'thocky'}),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(set_res.status_code, 200)
        self.assertEqual(set_res.json()['settings']['theme'], 'nord')
        self.assertTrue(set_res.json()['settings']['soundEnabled'])

        prof_res = self.client.patch(
            '/api/workspace/profile',
            data=json.dumps({'displayName': 'Aarav', 'dailyGoalSessions': 8}),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(prof_res.status_code, 200)
        self.assertEqual(prof_res.json()['profile']['displayName'], 'Aarav')
        self.assertEqual(prof_res.json()['profile']['dailyGoalSessions'], 8)

        # 5. Clear snippets -> stays empty on subsequent bootstrap
        clr_res = self.client.post('/api/workspace/snippets/clear', **self.guest_headers)
        self.assertEqual(clr_res.status_code, 200)
        boot_after = self.client.get('/api/workspace', **self.guest_headers)
        self.assertEqual(len(boot_after.json()['history']), 0)

    def test_custom_dsa_and_auth_merge_flow(self):
        # Guest creates custom category, problem, and completes a problem
        cat_res = self.client.post(
            '/api/workspace/dsa/categories',
            data=json.dumps({'name': 'Sliding Window'}),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(cat_res.status_code, 201)

        prob_res = self.client.post(
            '/api/workspace/dsa/problems',
            data=json.dumps({
                'category': 'Sliding Window',
                'title': 'Max Subarray K',
                'code': 'def max_sum(a, k):\n    return sum(a[:k])\nprint(max_sum([1,2,3], 2))',
                'language': 'Python',
                'expectedOutput': '3',
            }),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(prob_res.status_code, 201)
        prob_id = prob_res.json()['problem']['id']
        self.assertTrue(CustomDsaProblem.objects.filter(client_id=prob_id).exists())

        # Register account -> merges guest workspace into user account
        reg = self.client.post(
            '/api/auth/register',
            data=json.dumps({
                'email': 'typist@example.com',
                'password': 'password123',
                'displayName': 'Typist Pro',
                'completedDsaIds': [prob_id],
            }),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(reg.status_code, 201)
        token = reg.json()['token']
        self.assertTrue(AccountUser.objects.filter(email='typist@example.com').exists())

        auth_headers = {'HTTP_AUTHORIZATION': f'Bearer {token}', **self.guest_headers}
        me = self.client.get('/api/auth/me', **auth_headers)
        self.assertEqual(me.status_code, 200)
        self.assertIn(prob_id, me.json()['user']['completedDsaIds'])

        # Authenticated workspace has merged custom category & problem
        ws = self.client.get('/api/workspace', **auth_headers)
        self.assertEqual(ws.status_code, 200)
        self.assertIn('Sliding Window', ws.json()['customDsaCategories'])
        self.assertEqual(len(ws.json()['customDsaProblems']), 1)

        # Logout revokes token
        out = self.client.post('/api/auth/logout', **auth_headers)
        self.assertEqual(out.status_code, 200)
        me_after = self.client.get('/api/auth/me', **auth_headers)
        self.assertEqual(me_after.status_code, 401)

    def test_cookie_session_and_resume_state_persistence(self):
        # Register sets HttpOnly tb_auth_token cookie
        reg = self.client.post(
            '/api/auth/register',
            data=json.dumps({
                'email': 'resume@example.com',
                'password': 'password123',
                'displayName': 'Resumer',
            }),
            content_type='application/json',
            **self.guest_headers,
        )
        self.assertEqual(reg.status_code, 201)
        self.assertIn('tb_auth_token', reg.cookies)

        # Cookie alone authenticates /api/auth/me (simulating browser refresh)
        me = self.client.get('/api/auth/me')
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()['user']['email'], 'resume@example.com')

        # Save active page, DSA step number, and mid-session typing draft
        state_res = self.client.patch(
            '/api/workspace/state',
            data=json.dumps({
                'view': 'packs',
                'activeItemId': 'starter_preset-js-two-sum',
                'activeDsaCategory': 'Trees & BST',
                'activeDsaPage': 2,
                'activeDsaProblemId': 'dsa_tree_4',
                'activeDsaStep': 24,
                'typingDraft': {
                    'itemId': 'starter_preset-js-two-sum',
                    'cursor': 12,
                    'typedChars': ['f', 'u', 'n'],
                    'charStates': ['correct', 'correct', 'correct'],
                    'elapsedMs': 4200,
                },
            }),
            content_type='application/json',
        )
        self.assertEqual(state_res.status_code, 200)
        saved = state_res.json()['resumeState']
        self.assertEqual(saved['view'], 'packs')
        self.assertEqual(saved['activeDsaCategory'], 'Trees & BST')
        self.assertEqual(saved['activeDsaPage'], 2)
        self.assertEqual(saved['activeDsaStep'], 24)
        self.assertEqual(saved['typingDraft']['cursor'], 12)

        # Bootstrap returns the exact saved resumeState
        boot = self.client.get('/api/workspace')
        self.assertEqual(boot.status_code, 200)
        self.assertEqual(boot.json()['resumeState']['activeDsaStep'], 24)
        self.assertEqual(boot.json()['resumeState']['typingDraft']['cursor'], 12)

    def test_decks_and_validation_endpoints(self):
        deck_res = self.client.post(
            '/api/decks',
            data=json.dumps({
                'title': 'Quick JS Deck',
                'mode': 'code',
                'language': 'JavaScript',
                'content': 'console.log("hello");',
                'expectedOutput': 'hello',
            }),
            content_type='application/json',
        )
        self.assertEqual(deck_res.status_code, 201)
        deck_id = deck_res.json()['id']
        self.assertTrue(SharedDeck.objects.filter(id=deck_id).exists())

        get_res = self.client.get(f'/api/decks/{deck_id}')
        self.assertEqual(get_res.status_code, 200)
        self.assertEqual(get_res.json()['deck']['title'], 'Quick JS Deck')

        # Invalid URL for github import
        gh_bad = self.client.post(
            '/api/github/import',
            data=json.dumps({'url': 'http://example.com/secret'}),
            content_type='application/json',
        )
        self.assertEqual(gh_bad.status_code, 400)

        # Missing GEMINI_API_KEY returns 503 cleanly
        with patch.dict('os.environ', {'GEMINI_API_KEY': ''}, clear=False):
            ai_res = self.client.post(
                '/api/ai/extract-study',
                data=json.dumps({'text': 'Operating systems manage processes and memory.'}),
                content_type='application/json',
            )
            self.assertEqual(ai_res.status_code, 503)

    def test_user_data_isolation_between_accounts_and_guests(self):
        shared_browser_headers = {'HTTP_X_CLIENT_ID': 'shared_browser_cli_01'}

        # User A registers and creates private snippet + custom DSA problem
        reg_a = self.client.post(
            '/api/auth/register',
            data=json.dumps({
                'email': 'usera@example.com',
                'password': 'password123',
                'displayName': 'User A',
            }),
            content_type='application/json',
            **shared_browser_headers,
        )
        self.assertEqual(reg_a.status_code, 201)
        token_a = reg_a.json()['token']
        headers_a = {'HTTP_AUTHORIZATION': f'Bearer {token_a}', **shared_browser_headers}

        snip_a = self.client.post(
            '/api/workspace/snippets',
            data=json.dumps({
                'title': 'User A Private Code',
                'content': 'print("secret from A")',
                'mode': 'code',
                'language': 'Python',
            }),
            content_type='application/json',
            **headers_a,
        )
        self.assertEqual(snip_a.status_code, 201)

        cat_a = self.client.post(
            '/api/workspace/dsa/categories',
            data=json.dumps({'name': 'User A Private Track'}),
            content_type='application/json',
            **headers_a,
        )
        self.assertEqual(cat_a.status_code, 201)

        # User A signs out
        self.client.post('/api/auth/logout', **headers_a)

        # Guest on same browser adds a guest snippet, then User B logs into existing account
        reg_b = self.client.post(
            '/api/auth/register',
            data=json.dumps({
                'email': 'userb@example.com',
                'password': 'password123',
                'displayName': 'User B',
            }),
            content_type='application/json',
            **shared_browser_headers,
        )
        self.assertEqual(reg_b.status_code, 201)
        token_b = reg_b.json()['token']
        headers_b = {'HTTP_AUTHORIZATION': f'Bearer {token_b}', **shared_browser_headers}

        # Guest creates snippet on same browser after User B registered
        self.client.post('/api/auth/logout', **headers_b)
        guest_snip = self.client.post(
            '/api/workspace/snippets',
            data=json.dumps({
                'title': 'Shared Browser Guest Input',
                'content': 'guest only text',
                'mode': 'text',
            }),
            content_type='application/json',
            **shared_browser_headers,
        )
        self.assertEqual(guest_snip.status_code, 201)

        # User B logs back in -> must see ONLY User B's workspace (neither User A nor guest)
        login_b = self.client.post(
            '/api/auth/login',
            data=json.dumps({
                'email': 'userb@example.com',
                'password': 'password123',
            }),
            content_type='application/json',
            **shared_browser_headers,
        )
        self.assertEqual(login_b.status_code, 200)
        token_b2 = login_b.json()['token']
        ws_b = self.client.get(
            '/api/workspace',
            HTTP_AUTHORIZATION=f'Bearer {token_b2}',
            **shared_browser_headers,
        )
        self.assertEqual(ws_b.status_code, 200)
        titles_b = [s['title'] for s in ws_b.json()['history']]
        self.assertNotIn('User A Private Code', titles_b)
        self.assertNotIn('Shared Browser Guest Input', titles_b)
        self.assertNotIn('User A Private Track', ws_b.json()['customDsaCategories'])
