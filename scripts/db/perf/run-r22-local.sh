#!/usr/bin/env bash
set -euo pipefail

# R39 Wave 6 — Reproducible Local R22 Performance Harness (Disposable PG 17.11.0.004)
# Runs migrations 000–030, seeds realistic R22 volumes (scripts/db/perf/seed_volume_realistic.sql),
# captures cold & warm EXPLAIN (ANALYZE, FORMAT JSON) across all 9 C06/C07 assertions,
# and records DB size, table sizes, and connection/lock stats. Always cleans up container on exit.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PG_IMAGE="supabase/postgres@sha256:b15d862126dd2dac02da524696ccfde2dcce2ceaee0a58973b2727befe492706"
CONTAINER="r39-pg-r22-perf"
HOST_PORT="${R39_PERF_PG_PORT:-15543}"
PG_PASS="r39_perf_local_only"

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

cleanup

echo "=== R39 R22 Local Performance Harness ==="
echo "Image: $PG_IMAGE"
echo "Container: $CONTAINER (loopback 127.0.0.1:$HOST_PORT)"

docker run -d \
  --name "$CONTAINER" \
  -p "127.0.0.1:${HOST_PORT}:5432" \
  -e "POSTGRES_PASSWORD=${PG_PASS}" \
  -e "POSTGRES_DB=postgres" \
  "$PG_IMAGE" >/dev/null

wait_for_pg() {
  for i in $(seq 1 90); do
    if docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" pg_isready -h 127.0.0.1 -p 5432 -U postgres -d postgres >/dev/null 2>&1 \
      && docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -tAc "SELECT 1" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  echo "ERROR: PostgreSQL failed to become ready on TCP 127.0.0.1:5432" >&2
  exit 1
}

wait_for_pg

echo "--- Bootstrapping auth compatibility stub (GoTrue-free disposable PG) ---"
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q \
  -c "CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS \$\$ SELECT COALESCE(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb); \$\$;" \
  -c "CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS \$\$ SELECT COALESCE(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid; \$\$;" \
  -c "CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS \$\$ SELECT COALESCE(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text; \$\$;" \
  -c "GRANT EXECUTE ON FUNCTION auth.jwt(), auth.uid(), auth.role() TO postgres, anon, authenticated, service_role;" \
  -c "CREATE TABLE IF NOT EXISTS auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());" \
  -c "ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz, ADD COLUMN IF NOT EXISTS phone_confirmed_at timestamptz;" \
  -c "GRANT ALL ON auth.sessions TO postgres, service_role, supabase_auth_admin;"

echo "--- Applying migrations 000..030 ---"
APPLIED=0
for f in $(ls -1 "$REPO_ROOT/supabase/migrations"/*.sql | sort); do
  docker exec -i -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$f"
  APPLIED=$((APPLIED + 1))
done
echo "APPLIED_MIGRATIONS=$APPLIED"

echo "--- Seeding realistic R22 volume ---"
SEED_START=$(date +%s)
docker exec -i -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$REPO_ROOT/scripts/db/perf/seed_volume_realistic.sql"
SEED_END=$(date +%s)
echo "SEED_DURATION_SECONDS=$((SEED_END - SEED_START))"

echo "--- Skill progress state distribution ---"
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c \
  "SELECT learning_state, count(*) FROM public.skill_progress GROUP BY learning_state ORDER BY learning_state;"

echo "--- Database & Top Table Sizes ---"
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c \
  "SELECT pg_size_pretty(pg_database_size(current_database())) AS db_size;"
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c \
  "SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total_size, n_live_tup FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10;"

echo "--- COLD EXPLAIN PASS (after fresh PostgreSQL restart) ---"
docker restart "$CONTAINER" >/dev/null
wait_for_pg
docker exec -i -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 < "$REPO_ROOT/scripts/db/perf/explain_checks_r39.sql"

echo "--- WARM EXPLAIN PASS (cached shared_buffers) ---"
docker exec -i -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 < "$REPO_ROOT/scripts/db/perf/explain_checks_r39.sql"

echo "--- Container Resource Snapshot & PG Connection/Lock Stats ---"
docker stats --no-stream --format "container={{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}" "$CONTAINER" || true
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c \
  "SELECT state, count(*) FROM pg_stat_activity WHERE datname = current_database() GROUP BY state;"
docker exec -e "PGPASSWORD=${PG_PASS}" "$CONTAINER" psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c \
  "SELECT mode, count(*) FROM pg_locks GROUP BY mode ORDER BY count(*) DESC LIMIT 10;"

echo "=== R39 R22 HARNESS COMPLETED SUCCESSFULLY ==="
