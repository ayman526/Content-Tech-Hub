#!/bin/sh
# Container entrypoint (Vercel). Unlike scripts/start-prod.sh this never runs
# `prisma db push` or seed scripts: the production schema and data live in
# Supabase and change only through deliberate migrations.
set -e
cd /app

( cd services/pdf-processor && gunicorn app:app \
    --bind 127.0.0.1:8001 --workers 2 --timeout 300 --log-level warning ) &

exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
