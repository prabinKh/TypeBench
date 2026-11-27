from django.urls import path

from . import views

urlpatterns = [
    path('health', views.health, name='api-health'),
    path('ai/extract-study', views.ai_extract_study, name='api-ai-extract'),
    path('github/import', views.github_import, name='api-github-import'),
    path('decks', views.create_deck, name='api-create-deck'),
    path('decks/<str:deck_id>', views.get_deck, name='api-get-deck'),
    path('auth/register', views.auth_register, name='api-auth-register'),
    path('auth/login', views.auth_login, name='api-auth-login'),
    path('auth/me', views.auth_me, name='api-auth-me'),
    path('auth/logout', views.auth_logout, name='api-auth-logout'),
    path('auth/dsa-progress', views.auth_dsa_progress, name='api-auth-dsa-progress'),
    path('dsa/repos/<str:repo_key>/files', views.dsa_repo_files, name='api-dsa-repo-files'),
    path('dsa/repos/<str:repo_key>/load', views.dsa_repo_load, name='api-dsa-repo-load'),
    path('workspace', views.workspace_bootstrap, name='api-workspace-bootstrap'),
    path('workspace/snippets', views.workspace_create_snippet, name='api-workspace-snippets'),
    path('workspace/snippets/clear', views.workspace_clear_snippets, name='api-workspace-snippets-clear'),
    path('workspace/snippets/<str:snippet_id>', views.workspace_snippet_detail, name='api-workspace-snippet-detail'),
    path('workspace/snippets/<str:snippet_id>/results', views.workspace_record_result, name='api-workspace-snippet-results'),
    path('workspace/settings', views.workspace_update_settings, name='api-workspace-settings'),
    path('workspace/profile', views.workspace_update_profile, name='api-workspace-profile'),
    path('workspace/state', views.workspace_update_state, name='api-workspace-state'),
    path('workspace/dsa/categories', views.workspace_custom_dsa_categories, name='api-workspace-dsa-categories'),
    path('workspace/dsa/problems', views.workspace_create_custom_dsa_problem, name='api-workspace-dsa-problems'),
    path('workspace/dsa/problems/<str:problem_id>', views.workspace_delete_custom_dsa_problem, name='api-workspace-dsa-problem-detail'),
    path('workspace/dsa/complete', views.workspace_complete_dsa, name='api-workspace-dsa-complete'),
]
