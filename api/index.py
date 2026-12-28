#!/usr/bin/env python3
"""Vercel serverless entry point for the EatUp Pro API."""

import base64
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Windows consoles default to cp1252; the engine logs emoji, which would raise
# UnicodeEncodeError inside a serverless request.
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, 'reconfigure'):
        stream.reconfigure(encoding='utf-8', errors='replace')

# Serverless filesystems are read-only; keep the analytics database in /tmp.
if os.getenv('VERCEL'):
    import data.analytics_db as analytics_db

    analytics_db.DEFAULT_DB_PATH = Path('/tmp') / 'analytics.db'

from api_server import app  # noqa: E402  (must follow the DB path override)


def handler(request):
    """Translate a Vercel request into a Flask test-client call and back."""
    try:
        parsed = urlparse(request.url)
        path = parsed.path or '/'
        headers = dict(getattr(request, 'headers', {}) or {})
        body = request.get_data() if hasattr(request, 'get_data') else b''
        query = parsed.query

        with app.test_client() as client:
            response = client.open(
                path=path,
                method=request.method,
                headers=headers,
                data=body,
                query_string=query,
            )

        raw = response.get_data()
        try:
            body = raw.decode('utf-8')
            is_base64 = False
        except UnicodeDecodeError:
            body = base64.b64encode(raw).decode('ascii')
            is_base64 = True
        result = {
            'statusCode': response.status_code,
            'headers': {name: value for name, value in response.headers},
            'body': body,
        }
        if is_base64:
            result['isBase64Encoded'] = True
        return result
    except Exception as exc:
        return {
            'statusCode': 500,
            'headers': {'Content-Type': 'application/json'},
            'body': json.dumps({'error': str(exc), 'type': type(exc).__name__}),
        }
