from django.contrib import admin

from .models import (
    AccountUser,
    AuthToken,
    CustomDsaProblem,
    SharedDeck,
    SnippetItem,
    TypingSessionRecord,
    WorkspaceProfile,
)


@admin.register(AccountUser)
class AccountUserAdmin(admin.ModelAdmin):
    list_display = ('id', 'email', 'display_name', 'dsa_solved_count', 'created_at')
    search_fields = ('id', 'email', 'display_name')

    @admin.display(description='DSA Solved')
    def dsa_solved_count(self, obj: AccountUser) -> int:
        return len(obj.completed_dsa_ids or [])


@admin.register(AuthToken)
class AuthTokenAdmin(admin.ModelAdmin):
    list_display = ('user', 'revoked', 'created_at', 'expires_at')
    list_filter = ('revoked',)
    search_fields = ('user__email', 'token')


@admin.register(WorkspaceProfile)
class WorkspaceProfileAdmin(admin.ModelAdmin):
    list_display = (
        'workspace_key',
        'user',
        'display_name',
        'dsa_solved_count',
        'active_view',
        'active_dsa_category',
        'active_dsa_step',
        'updated_at',
    )
    search_fields = ('workspace_key', 'display_name', 'user__email')

    @admin.display(description='DSA Solved')
    def dsa_solved_count(self, obj: WorkspaceProfile) -> int:
        return len(obj.completed_dsa_ids or [])

    @admin.display(description='Current View')
    def active_view(self, obj: WorkspaceProfile) -> str:
        return (obj.resume_state or {}).get('view') or 'home'

    @admin.display(description='DSA Track')
    def active_dsa_category(self, obj: WorkspaceProfile) -> str:
        return (obj.resume_state or {}).get('activeDsaCategory') or '-'

    @admin.display(description='DSA Step #')
    def active_dsa_step(self, obj: WorkspaceProfile):
        return (obj.resume_state or {}).get('activeDsaStep') or '-'


@admin.register(SnippetItem)
class SnippetItemAdmin(admin.ModelAdmin):
    list_display = (
        'title',
        'mode',
        'language',
        'workspace',
        'attempts',
        'best_wpm',
        'srs_stage',
        'dsa_problem_id',
        'last_practiced_at',
    )
    list_filter = ('mode', 'language', 'srs_stage')
    search_fields = ('title', 'content', 'question', 'dsa_problem_id', 'workspace__workspace_key')


@admin.register(TypingSessionRecord)
class TypingSessionRecordAdmin(admin.ModelAdmin):
    list_display = (
        'snippet_title',
        'mode',
        'workspace',
        'wpm',
        'accuracy',
        'duration_sec',
        'recall_level',
        'completed_at',
    )
    list_filter = ('mode', 'recall_level')
    search_fields = ('snippet_title', 'workspace__workspace_key')


@admin.register(CustomDsaProblem)
class CustomDsaProblemAdmin(admin.ModelAdmin):
    list_display = ('title', 'category', 'order', 'difficulty', 'language', 'workspace')
    list_filter = ('difficulty', 'language', 'category')
    search_fields = ('title', 'category', 'question', 'workspace__workspace_key')


@admin.register(SharedDeck)
class SharedDeckAdmin(admin.ModelAdmin):
    list_display = ('id', 'title', 'mode', 'language', 'created_at')
    list_filter = ('mode', 'language')
    search_fields = ('id', 'title')
