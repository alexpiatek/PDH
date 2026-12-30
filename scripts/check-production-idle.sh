#!/usr/bin/env bash
# Fail closed on missing telemetry or any game since this runtime started.
set -euo pipefail
test "$(docker inspect -f '{{.State.Health.Status}}' pdh-nakama-1)" = healthy
activity=$(docker logs pdh-nakama-1 2>&1 | awk '/match\.init|match\.join|match\.auto_action/{n++} /Startup done/{started=1} END{if(!started)exit 1; print n+0}')
recent=$(docker exec -i pdh-postgres-1 sh -c 'psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT count(*) FROM storage WHERE
(collection IN ('pdh_match_checkpoints','pdh_chip_ledger') AND update_time > now()-interval '30 minutes')
OR (collection='pdh_player_profiles' AND value->>'allocation' IS NOT NULL)
OR (collection='pdh_match_checkpoints' AND value->>'phase' IS DISTINCT FROM 'waiting');
SQL
)
echo "Match events since startup $activity, active or recent records $recent"
test "$activity:$recent" = 0:0
