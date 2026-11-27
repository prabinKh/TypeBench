
from django.db import models


class AccountUser(models.Model):
    """Registered TypeBench user account stored in SQLite."""

    id = models.CharField(max_length=64, primary_key=True)
    email = models.EmailField(max_length=160, unique=True)
    display_name = models.CharField(max_length=64)
    password_hash = models.CharField(max_length=256)
    completed_dsa_ids = models.JSONField(default=list)
    created_at = models.BigIntegerField()

    class Meta:
        db_table = 'tb_users'

    def to_public_dict(self) -> dict:
        return {
            'id': self.id,
            'email': self.email,
            'displayName': self.display_name,
            'createdAt': self.created_at,
            'completedDsaIds': list(self.completed_dsa_ids or []),
        }


class AuthToken(models.Model):
    """Database-persisted bearer authentication token."""

    token = models.CharField(max_length=128, primary_key=True)
    user = models.ForeignKey(AccountUser, on_delete=models.CASCADE, related_name='tokens')
    revoked = models.BooleanField(default=False)
    created_at = models.BigIntegerField()
    expires_at = models.BigIntegerField()

    class Meta:
        db_table = 'tb_auth_tokens'


class WorkspaceProfile(models.Model):
    """Persistent user or guest workspace settings, streaks, and DSA progress."""

    workspace_key = models.CharField(max_length=128, primary_key=True)
    user = models.OneToOneField(
        AccountUser,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='workspace',
    )
    display_name = models.CharField(max_length=64, default='Typist')
    daily_goal_sessions = models.PositiveIntegerField(default=5)
    plan = models.CharField(max_length=16, default='free')
    settings = models.JSONField(default=dict)
    daily_logs = models.JSONField(default=dict)
    session_history = models.JSONField(default=list)
    completed_dsa_ids = models.JSONField(default=list)
    custom_dsa_categories = models.JSONField(default=list)
    resume_state = models.JSONField(default=dict)
    updated_at = models.BigIntegerField()

    class Meta:
        db_table = 'tb_workspaces'


class SnippetItem(models.Model):
    """Typing practice snippet / history item persisted per workspace."""

    workspace = models.ForeignKey(
        WorkspaceProfile, on_delete=models.CASCADE, related_name='snippets'
    )
    client_id = models.CharField(max_length=128)
    title = models.CharField(max_length=200)
    content = models.TextField()
    mode = models.CharField(max_length=16)  # code | text | qa
    language = models.CharField(max_length=32, null=True, blank=True)
    question = models.TextField(null=True, blank=True)
    expected_output = models.TextField(null=True, blank=True)
    qa_items = models.JSONField(null=True, blank=True)
    created_at = models.BigIntegerField()
    last_practiced_at = models.BigIntegerField()
    attempts = models.PositiveIntegerField(default=0)
    best_wpm = models.FloatField(null=True, blank=True)
    best_accuracy = models.FloatField(null=True, blank=True)
    last_result = models.JSONField(null=True, blank=True)
    recent_results = models.JSONField(default=list)
    srs_interval_days = models.PositiveIntegerField(default=0)
    srs_next_review_at = models.BigIntegerField(null=True, blank=True)
    srs_stage = models.CharField(max_length=16, default='new')
    srs_streak = models.PositiveIntegerField(default=0)
    source_tag = models.CharField(max_length=120, null=True, blank=True)
    dsa_problem_id = models.CharField(max_length=128, null=True, blank=True)
    dsa_category = models.CharField(max_length=120, null=True, blank=True)

    class Meta:
        db_table = 'tb_snippets'
        unique_together = ('workspace', 'client_id')
        ordering = ['-last_practiced_at', '-created_at']

    def to_frontend_dict(self) -> dict:
        data = {
            'id': self.client_id,
            'title': self.title,
            'content': self.content,
            'mode': self.mode,
            'createdAt': self.created_at,
            'lastPracticedAt': self.last_practiced_at,
            'attempts': self.attempts,
            'bestWpm': self.best_wpm,
            'bestAccuracy': self.best_accuracy,
            'lastResult': self.last_result,
            'recentResults': list(self.recent_results or []),
            'srsIntervalDays': self.srs_interval_days,
            'srsStage': self.srs_stage,
            'srsStreak': self.srs_streak,
        }
        if self.language:
            data['language'] = self.language
        if self.question:
            data['question'] = self.question
        if self.expected_output:
            data['expectedOutput'] = self.expected_output
        if self.qa_items is not None:
            data['qaItems'] = self.qa_items
        if self.srs_next_review_at is not None:
            data['srsNextReviewAt'] = self.srs_next_review_at
        if self.source_tag:
            data['sourceTag'] = self.source_tag
        if self.dsa_problem_id:
            data['dsaProblemId'] = self.dsa_problem_id
        if self.dsa_category:
            data['dsaCategory'] = self.dsa_category
        return data


class TypingSessionRecord(models.Model):
    """Normalized database record for every completed typing test attempt."""

    result_id = models.CharField(max_length=128)
    workspace = models.ForeignKey(
        WorkspaceProfile, on_delete=models.CASCADE, related_name='typing_records'
    )
    snippet = models.ForeignKey(
        SnippetItem, null=True, blank=True, on_delete=models.SET_NULL, related_name='records'
    )
    snippet_title = models.CharField(max_length=200)
    mode = models.CharField(max_length=16)
    completed_at = models.BigIntegerField()
    wpm = models.FloatField()
    raw_wpm = models.FloatField()
    cpm = models.FloatField()
    accuracy = models.FloatField()
    net_accuracy = models.FloatField()
    consistency = models.FloatField()
    duration_sec = models.FloatField()
    char_stats = models.JSONField(default=dict)
    avg_latency_ms = models.FloatField(default=0)
    fastest_latency_ms = models.FloatField(default=0)
    slowest_latency_ms = models.FloatField(default=0)
    samples = models.JSONField(default=list)
    weak_keys = models.JSONField(default=list)
    qa_breakdown = models.JSONField(null=True, blank=True)
    recall_level = models.CharField(max_length=16, default='full')

    class Meta:
        db_table = 'tb_typing_sessions'
        ordering = ['-completed_at']


class CustomDsaProblem(models.Model):
    """User-created DSA problem stored per workspace."""

    workspace = models.ForeignKey(
        WorkspaceProfile, on_delete=models.CASCADE, related_name='custom_dsa_problems'
    )
    client_id = models.CharField(max_length=128)
    order = models.PositiveIntegerField(default=1)
    category = models.CharField(max_length=120)
    title = models.CharField(max_length=200)
    difficulty = models.CharField(max_length=16, default='Medium')
    language = models.CharField(max_length=32, default='C++')
    source_repo = models.CharField(max_length=32, default='custom')
    source_repo_name = models.CharField(max_length=120, default='Custom Algorithm')
    source_file = models.CharField(max_length=200, default='')
    question = models.TextField()
    code = models.TextField()
    expected_output = models.TextField(default='Verified output.')
    answer_explanation = models.TextField(default='')
    time_complexity = models.CharField(max_length=64, default='O(n)')
    space_complexity = models.CharField(max_length=64, default='O(1)')
    created_at = models.BigIntegerField()

    class Meta:
        db_table = 'tb_custom_dsa_problems'
        unique_together = ('workspace', 'client_id')
        ordering = ['order', 'created_at']

    def to_frontend_dict(self) -> dict:
        return {
            'id': self.client_id,
            'order': self.order,
            'category': self.category,
            'title': self.title,
            'difficulty': self.difficulty,
            'language': self.language,
            'sourceRepo': self.source_repo,
            'sourceRepoName': self.source_repo_name,
            'sourceFile': self.source_file,
            'question': self.question,
            'code': self.code,
            'expectedOutput': self.expected_output,
            'answerExplanation': self.answer_explanation,
            'timeComplexity': self.time_complexity,
            'spaceComplexity': self.space_complexity,
        }


class SharedDeck(models.Model):
    """1-click shareable study deck stored in SQLite."""

    id = models.CharField(max_length=32, primary_key=True)
    title = models.CharField(max_length=120)
    content = models.TextField()
    mode = models.CharField(max_length=16)
    language = models.CharField(max_length=32, null=True, blank=True)
    question = models.TextField(null=True, blank=True)
    expected_output = models.TextField(null=True, blank=True)
    qa_items = models.JSONField(null=True, blank=True)
    created_at = models.BigIntegerField()

    class Meta:
        db_table = 'tb_shared_decks'

    def to_frontend_dict(self) -> dict:
        data = {
            'id': self.id,
            'title': self.title,
            'content': self.content,
            'mode': self.mode,
            'createdAt': self.created_at,
        }
        if self.mode == 'code':
            data['language'] = self.language or 'Custom'
            if self.question:
                data['question'] = self.question
            if self.expected_output:
                data['expectedOutput'] = self.expected_output
        if self.mode == 'qa' and self.qa_items is not None:
            data['qaItems'] = self.qa_items
        return data
