#!/bin/sh
# Run after a successful local dump with a pre-initialized restic repository.
set -eu
umask 077
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}"
dump=${1:?Provide the completed PostgreSQL dump path}
[ -f "$dump" ] && [ -s "$dump" ] && [ -r "$RESTIC_PASSWORD_FILE" ]
restic backup --tag bondi-postgres -- "$dump"
restic check
