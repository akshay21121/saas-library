#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL must be set"
  exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/librarypilot_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${OUT_FILE}"

echo "Backup written: ${OUT_FILE}"
pg_restore --list "${OUT_FILE}" > /dev/null
echo "Archive integrity verified."

find "${BACKUP_DIR}" -name "librarypilot_*.dump" -type f -mtime +"${RETENTION_DAYS}" -delete
