#!/usr/bin/env bash
set -euo pipefail

APP_UNIT="n2n-chat.service"
DB_UNIT="mariadb.service"
HEALTH_URL="http://127.0.0.1:3000/api/health"
LOCK_FILE="/run/n2n-watchdog.lock"
START_GRACE_SECONDS=90
HEALTH_WAIT_SECONDS=120

log() {
  printf '[%s] %s\n' "$(date -Is)" "$*"
}

healthy() {
  curl -fsS --max-time 5 "$HEALTH_URL" >/dev/null 2>&1
}

# Never run two watchdogs at the same time.
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

if healthy; then
  exit 0
fi

log "health check failed: $HEALTH_URL"

# The app needs MariaDB. Bring it back first if it was stopped.
if ! systemctl is-active --quiet "$DB_UNIT"; then
  log "$DB_UNIT is not active; starting it"
  systemctl start "$DB_UNIT" || true
  for _ in $(seq 1 20); do
    systemctl is-active --quiet "$DB_UNIT" && break
    sleep 2
  done
  if ! systemctl is-active --quiet "$DB_UNIT"; then
    log "$DB_UNIT did not become active"
  fi
fi

if systemctl is-active --quiet "$APP_UNIT"; then
  active_since="$(systemctl show -p ActiveEnterTimestampMonotonic --value "$APP_UNIT" 2>/dev/null || true)"
  [[ "$active_since" =~ ^[0-9]+$ ]] || active_since=0
  now_us="$(awk '{ printf "%.0f", $1 * 1000000 }' /proc/uptime)"
  age_seconds=$(( (now_us - active_since) / 1000000 ))

  # A slow start under load is not a hang; give it time before restarting.
  if (( age_seconds < START_GRACE_SECONDS )); then
    log "$APP_UNIT is active for ${age_seconds}s; waiting for startup"
    for _ in $(seq 1 25); do
      if healthy; then
        log "recovered during startup grace period"
        exit 0
      fi
      sleep 2
    done
  fi

  log "restarting $APP_UNIT"
  systemctl restart "$APP_UNIT" || true
else
  log "$APP_UNIT is not active; starting it"
  systemctl reset-failed "$APP_UNIT" 2>/dev/null || true
  systemctl start "$APP_UNIT" || true
fi

for _ in $(seq 1 $((HEALTH_WAIT_SECONDS / 2))); do
  if healthy; then
    log "$APP_UNIT is healthy again"
    exit 0
  fi
  sleep 2
done

log "$APP_UNIT is still unhealthy after ${HEALTH_WAIT_SECONDS}s"
exit 1
