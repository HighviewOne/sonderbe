#!/usr/bin/env bash
# One-time setup for supabase_backup.sh; also use it after changing the database password.
# Copied to hamptonserver:~/sonderbe_backup/setup.sh. From the Dell: ssh -t hamptonserver /home/highview/sonderbe_backup/setup.sh
# Asks for the live database password (not shown while typing), saves it to config (600), runs one real backup
# with a restore test, and only if that works adds the nightly crontab line.
set -euo pipefail
umask 077
D=/home/highview/sonderbe_backup
[ -t 0 ] || { echo "Run this in a terminal so it can ask for the password."; exit 1; }
printf 'SonderBe live database password (nothing shows as you type or paste), then Enter: '
IFS= read -rs pw; echo
[ -n "$pw" ] || { echo "Empty password; nothing changed."; exit 1; }
[ ! -f "$D/config" ] || cp -p "$D/config" "$D/config.previous"
printf '%s\n' 'DB_HOST=aws-1-us-east-1.pooler.supabase.com' 'DB_PORT=5432' \
  'DB_USER=postgres.gfeeiyjhjapysiqxwiqi' "DB_PASSWORD=$pw" > "$D/config"
unset pw
echo "Saved. Running the first backup and restore test (a minute or two)..."
if ! BACKUP_NO_ALERT=1 "$D/backup.sh" 2>&1 | tee -a "$D/backup.log"; then
  [ ! -f "$D/config.previous" ] || mv "$D/config.previous" "$D/config"
  echo; echo "The backup did not work, so the crontab was not changed. 'password authentication failed' means the password was wrong: run this again."
  exit 1
fi
rm -f "$D/config.previous"
if crontab -l | grep -q 'sonderbe_backup/backup.sh'; then
  echo "The nightly crontab line is already there."
else
  crontab -l > "$HOME/backups/crontab_$(date +%F)_pre-sonderbe-backup.txt"
  { crontab -l
    echo "# SonderBe live database backup (11:30 UTC = 03:30 PST / 04:30 PDT); Telegram if it fails - source: Dell ~/Projects/sonderbe/ops/supabase_backup.sh"
    echo "30 11 * * * $D/backup.sh >> $D/backup.log 2>&1"
  } | crontab -
  echo "Added the nightly crontab line."
fi
echo "Done."
