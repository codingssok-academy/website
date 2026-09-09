#!/usr/bin/env bash
# Run as the local postgres OS user in WSL. No network, credentials or hosted DB.
set -euo pipefail
repo=$(cd -- "${1:?Pass the repository directory}" && pwd)
pg_bin=$(pg_config --bindir)
task_dir=$(mktemp -d /tmp/codingssok-parent-code-XXXXXX)
cleanup() {
    "$pg_bin/pg_ctl" -D "$task_dir/data" -m fast -w stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
unset PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
"$pg_bin/initdb" -D "$task_dir/data" --auth-local=trust --auth-host=reject >/dev/null
# Empty listen_addresses means Unix socket only: cannot reach any remote DB.
"$pg_bin/pg_ctl" -D "$task_dir/data" -l "$task_dir/server.log" \
    -o "-c listen_addresses='' -c unix_socket_directories='$task_dir'" -w start >/dev/null
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$task_dir" -U postgres -d postgres)
for file in \
    scripts/fixtures/parent-code-local-auth.sql \
    supabase/fresh-start/001_identity_access.sql \
    supabase/fresh-start/002_access_code_admin.sql \
    supabase/fresh-start/019_parent_code_display.sql \
    supabase/fresh-start/verify_019_parent_code_display.sql; do
    printf 'Checking %s\n' "$file"
    "${psql_local[@]}" -q -f "$repo/$file"
done
"${psql_local[@]}" -c "do \$\$ begin
    if exists (select 1 from public.students)
       or exists (select 1 from auth.users)
       or exists (select 1 from private.student_access_credentials)
       or exists (select 1 from private.parent_code_display) then
        raise exception 'Test data remained after rollback';
    end if;
end \$\$;"
"${psql_local[@]}" -c "select version();"
printf 'PASS: isolated Unix-socket database verification completed. Cluster stopped on exit.\n'
printf 'Local test cluster/logs retained at %s (fake data only).\n' "$task_dir"
