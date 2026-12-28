#!/usr/bin/env bash
# Nightly dump of SonderBe's LIVE Supabase database, run on hamptonserver by highview's crontab (11:30 UTC =
# 03:30 PST / 04:30 PDT, clear of the 03:00 Pacific internet drop). The free tier has no backups of its own.
# Source of truth: Dell ~/Projects/sonderbe/ops/supabase_backup.sh, copied to hamptonserver:~/sonderbe_backup/.
#  1. pg_dump (custom format) of the public, auth and storage schemas through the session pooler. Read-only.
#  2. Restores that dump into a throwaway offline Postgres container and checks that auth.users and
#     public.profiles have rows. A dump that won't restore counts as a failure (the file is kept, marked .unverified).
#  3. Writes ~/backups/sonderbe/<UTC time>-sonderbe.dump (600) and keeps KEEP_DAYS days. Old dumps are pruned
#     only after a good run, so a broken job never deletes the last good copies.
# NOT INCLUDED: the uploaded files themselves (client-documents and profile-images buckets). The dump only lists them.
# Config: ~/sonderbe_backup/config (600), written by supabase_backup_setup.sh. Set BACKUP_CONFIG/BACKUP_DEST to test.
# On failure: Telegram via ~/scripts/_telegram_notify.py (falls back to email). Silent on success.
# Restore by hand: pg_restore --no-owner --no-privileges -n public -d <connection> <file>. Into a new Supabase project,
# auth and storage tables already exist, so load auth.users data first (--data-only -n auth -t users -t identities).
set -uo pipefail
umask 077
HERE="$HOME/sonderbe_backup"
CONFIG="${BACKUP_CONFIG:-$HERE/config}"
DEST="${BACKUP_DEST:-$HOME/backups/sonderbe}"
IMAGE="postgres:17-alpine"   # pg_dump must be at least as new as the server (Supabase project: Postgres 17 or older)
KEEP_DAYS=14
OUT=$(mktemp)
CHECK="sonderbe-restore-check-$$"
trap 'rm -f "$OUT"; docker rm -f "$CHECK" >/dev/null 2>&1' EXIT

# Read values literally: the password may hold $, quotes or spaces, so never `source` this file.
cfg() { sed -n "s/^$1=//p" "$CONFIG" | head -1; }

dump() {
  docker run --rm --network "$NET" -e PGPASSWORD -e PGSSLMODE -e PGCONNECT_TIMEOUT=20 "$IMAGE" \
    timeout 900 pg_dump -h "$HOST" -p "$PORT" -U "$DBUSER" -d postgres \
    -Fc --lock-wait-timeout=60s -n public -n auth -n storage > "$1"
}

restore_check() {
  local sql="docker exec -i $CHECK psql -qAt -v ON_ERROR_STOP=1 -U postgres -d postgres" i up=0
  docker run -d --rm --name "$CHECK" --network none --memory 1g --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_PASSWORD=throwaway "$IMAGE" >/dev/null || return 1
  # Over TCP on purpose: during its first start the image runs a temporary server on the socket only.
  for i in $(seq 60); do
    docker exec "$CHECK" pg_isready -q -h 127.0.0.1 -U postgres && { up=1; break; }; sleep 1
  done
  [ "$up" = 1 ] || { echo "ERROR: the restore-check container didn't start"; return 1; }
  # What Supabase provides around the dumped schemas: its roles and the extensions schema.
  $sql <<'SQL' || return 1
DROP SCHEMA public CASCADE;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE authenticator;
CREATE ROLE supabase_admin; CREATE ROLE supabase_auth_admin; CREATE ROLE supabase_storage_admin; CREATE ROLE dashboard_user;
CREATE SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE EXTENSION pg_trgm SCHEMA extensions; CREATE EXTENSION citext SCHEMA extensions;
SQL
  docker exec -i "$CHECK" pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d postgres < "$1" || return 1
  local users profiles tables files
  users=$($sql -c 'SELECT count(*) FROM auth.users' </dev/null) || return 1
  profiles=$($sql -c 'SELECT count(*) FROM public.profiles' </dev/null) || return 1
  tables=$($sql -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'" </dev/null) || return 1
  files=$($sql -c 'SELECT count(*) FROM storage.objects' </dev/null) || return 1
  echo "restored: $tables public tables, $users users, $profiles profiles; $files uploaded files listed (files themselves NOT backed up)"
  [ "$users" -gt 0 ] && [ "$profiles" -gt 0 ] || { echo "ERROR: restored copy has no users or no profiles"; return 1; }
}

run() {
  [ -r "$CONFIG" ] || { echo "ERROR: no config at $CONFIG (run ~/sonderbe_backup/setup.sh)"; return 1; }
  HOST=$(cfg DB_HOST); PORT=$(cfg DB_PORT); DBUSER=$(cfg DB_USER); NET=$(cfg DB_NETWORK); NET=${NET:-bridge}
  PGPASSWORD=$(cfg DB_PASSWORD); PGSSLMODE=$(cfg DB_SSLMODE); PGSSLMODE=${PGSSLMODE:-require}
  export PGPASSWORD PGSSLMODE
  [ -n "$HOST" ] && [ -n "$PORT" ] && [ -n "$DBUSER" ] && [ -n "$PGPASSWORD" ] || { echo "ERROR: $CONFIG is incomplete"; return 1; }
  install -d -m 700 "$DEST" || return 1
  find "$DEST" -maxdepth 1 -name '*.dump.tmp' -delete
  local file; file="$DEST/$(date -u +%Y-%m-%dT%H-%M-%S)-sonderbe.dump"
  if ! dump "$file.tmp"; then
    echo "first try failed; trying again in ${RETRY_WAIT:-60} s"; sleep "${RETRY_WAIT:-60}"
    dump "$file.tmp" || { rm -f "$file.tmp"; echo "ERROR: pg_dump failed twice"; return 1; }
  fi
  if ! restore_check "$file.tmp"; then
    mv "$file.tmp" "$file.unverified"
    echo "ERROR: the dump did not pass the restore test; kept as $file.unverified"; return 1
  fi
  mv "$file.tmp" "$file"
  find "$DEST" -maxdepth 1 \( -name '*-sonderbe.dump' -o -name '*-sonderbe.dump.unverified' \) -mtime +"$KEEP_DAYS" -delete
  echo "ok: $(basename "$file") $(du -h "$file" | cut -f1); $(find "$DEST" -maxdepth 1 -name '*-sonderbe.dump' | wc -l) dumps kept"
}

exec 9>"$HERE/.lock"; flock -n 9 || { echo "another run is in progress"; exit 1; }
echo "== $(date -u +'%F %T') UTC"
run > "$OUT" 2>&1; rc=$?
cat "$OUT"
if [ "$rc" -ne 0 ] && [ -z "${BACKUP_NO_ALERT:-}" ]; then
  { echo "Last night's backup of SonderBe's live database didn't work. Earlier backups are still in place."
    echo; tail -8 "$OUT"
    echo; echo "Log: hamptonserver:~/sonderbe_backup/backup.log. Run it again: ~/sonderbe_backup/backup.sh"
  } | python3 "$HOME/scripts/_telegram_notify.py" "SonderBe database backup failed"
fi
exit "$rc"
