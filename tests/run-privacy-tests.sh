#!/usr/bin/env bash
# Runs supabase/schema.sql on a throwaway local Postgres and checks every
# privacy rule. Needs Postgres installed (initdb, pg_ctl, psql).
set -euo pipefail
cd "$(dirname "$0")/.."

BIN=$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")
DIR=$(mktemp -d)
PORT=${PORT:-54329}
RUN=()
if [ "$(id -u)" = 0 ]; then
  id pgtest >/dev/null 2>&1 || useradd -M pgtest
  chown pgtest "$DIR"
  chmod a+rx tests supabase supabase/updates && chmod a+r tests/*.sql supabase/*.sql supabase/updates/*.sql
  RUN=(runuser -u pgtest --)
fi
trap '"${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/db" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT

"${RUN[@]}" "$BIN/initdb" -D "$DIR/db" -U postgres >/dev/null
"${RUN[@]}" "$BIN/pg_ctl" -D "$DIR/db" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start -w >/dev/null

PSQL=("${RUN[@]}" "$BIN/psql" -h "$DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f tests/mock-supabase.sql >/dev/null
"${PSQL[@]}" -f supabase/schema.sql >/dev/null
for f in supabase/updates/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
"${PSQL[@]}" -t -A -f tests/privacy-tests.sql
