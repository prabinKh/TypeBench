import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = 'Idempotently creates a Django superuser from DJANGO_SUPERUSER_* environment variables.'

    def handle(self, *args, **options):
        email = os.environ.get('DJANGO_SUPERUSER_EMAIL', '').strip()
        password = os.environ.get('DJANGO_SUPERUSER_PASSWORD', '')
        username = os.environ.get('DJANGO_SUPERUSER_USERNAME', '').strip() or email

        if not username or not password:
            self.stdout.write('Skipping ensure_superuser: DJANGO_SUPERUSER_USERNAME/EMAIL or DJANGO_SUPERUSER_PASSWORD not set.')
            return

        User = get_user_model()
        if User.objects.filter(username=username).exists() or (
            email and User.objects.filter(email=email).exists()
        ):
            self.stdout.write(f'Superuser already exists for {username}.')
            return

        User.objects.create_superuser(username=username, email=email, password=password)
        self.stdout.write(self.style.SUCCESS(f'Created superuser "{username}".'))
