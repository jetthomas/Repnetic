#!/bin/bash
# Backs up the BarMetric database and sends it to a Windows PC over SSH (README: "Automatic backups").
# launchd runs it every hour (scripts/db-backup.plist). It makes a backup every BACKUP_EVERY_DAYS days
# (7 = weekly, 1 = daily) and sends every one the PC hasn't got yet, so a PC that was asleep or off
# catches up the next time it's on.
# Failures show a macOS notification; the log is $BACKUP_DIR/backup.log.
set -euo pipefail

# Settings, from the launchd job
PC=${BACKUP_PC:?set BACKUP_PC to you@your-pc, e.g. jet@DESKTOP-1234.local}
PC_DIR=${BACKUP_PC_DIR:-BarMetricBackups} # in your Windows home folder
DIR=${BACKUP_DIR:-$HOME/BarMetricBackups} # on this Mac
KEEP=${BACKUP_KEEP:-14}                   # sent backups kept on this Mac
EVERY_DAYS=${BACKUP_EVERY_DAYS:-1}        # a new backup once the newest is this many days old
CONTAINER=${BACKUP_CONTAINER:-gymdb}
KEY=${BACKUP_KEY:-$HOME/.ssh/barmetric_backup}
ITEM=${BACKUP_KEYCHAIN_ITEM:-barmetric-db-backup} # the sa password, in your Keychain

# launchd's PATH doesn't include docker
PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
# The backups hold members' emails, password hashes and health data: only you may read them
umask 077

log() { echo "$(date '+%F %T') $*"; }
fail() {
  log "FAILED: $*"
  osascript -e "display notification \"$*\" with title \"BarMetric backup failed\"" || true
  exit 1
}

# 0 or a typo would mean a new backup every hour
case $EVERY_DAYS in
*[!0-9]* | 0) fail "BACKUP_EVERY_DAYS must be a whole number of days, like 7 or 1, not '$EVERY_DAYS'" ;;
esac
mkdir -p "$DIR"

# A new backup once the newest is $EVERY_DAYS days old, by the hourly run that finds it so.
# COPY_ONLY: a one-off copy that changes nothing in the database
if [ -z "$(find "$DIR" -name 'Gym_App_*.bak' -mmin -$((EVERY_DAYS * 24 * 60)))" ]; then
  f=Gym_App_$(date +%F_%H%M).bak
  # Exported for `docker exec -e`, which then passes it by name: no password on any command line
  SQLCMDPASSWORD=$(security find-generic-password -s "$ITEM" -a sa -w) ||
    fail "No sa password in the Keychain item $ITEM"
  export SQLCMDPASSWORD
  docker exec -e SQLCMDPASSWORD "$CONTAINER" /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa \
    -Q "BACKUP DATABASE Gym_App TO DISK = N'/var/opt/mssql/data/$f' WITH INIT, COPY_ONLY, CHECKSUM" \
    >/dev/null || fail "SQL Server couldn't make the backup. Is $CONTAINER running?"
  # Out of the container (.part first, so a half copy never counts as a backup), then gone from it
  docker cp "$CONTAINER:/var/opt/mssql/data/$f" "$DIR/$f.part" || fail "Couldn't copy $f out of $CONTAINER"
  chmod 600 "$DIR/$f.part"
  mv "$DIR/$f.part" "$DIR/$f"
  docker exec -u root "$CONTAINER" rm -f "/var/opt/mssql/data/$f"
  log "made $f"
fi

# Send each backup the PC hasn't got. BatchMode: fail rather than wait for a password nobody types
for f in "$DIR"/Gym_App_*.bak; do
  [ -e "$f" ] && [ ! -e "$f.sent" ] || continue
  if printf -- '-mkdir "%s"\nput "%s" "%s/"\n' "$PC_DIR" "$f" "$PC_DIR" |
    sftp -b - -i "$KEY" -o BatchMode=yes -o ConnectTimeout=10 "$PC" >/dev/null 2>&1; then
    touch "$f.sent"
    log "sent $(basename "$f")"
  else
    log "couldn't reach $PC: $(basename "$f") goes on the next run"
    break
  fi
done

# Keep the newest $KEEP on this Mac. One the PC hasn't got is never deleted.
# shortcut: the PC keeps every backup (a few MB each); delete old ones there by hand, or add an
# sftp rm here if that gets big
ls -1 "$DIR"/Gym_App_*.bak 2>/dev/null | sort -r | tail -n +$((KEEP + 1)) | while IFS= read -r f; do
  if [ -e "$f.sent" ]; then rm -f "$f" "$f.sent" "$f.warned"; fi
done || true # pipefail: ls with nothing to list isn't a failure

# A backup the PC still hasn't got 2 days after it was made: said once (.warned), not every hour
late=
for f in "$DIR"/Gym_App_*.bak; do
  if [ -e "$f" ] && [ ! -e "$f.sent" ] && [ ! -e "$f.warned" ] && [ -n "$(find "$f" -mmin +$((2 * 24 * 60)))" ]; then
    touch "$f.warned"
    late=$f
  fi
done
[ -z "$late" ] || fail "$(basename "$late") hasn't reached your PC in 2 days. Is it on, with SSH running?"
exit 0
