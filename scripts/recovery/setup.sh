#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C
readonly db=printingbg_restore_rehearsal port=55433 operator=printingbg_restore_operator
readonly bundle=postgres-17.6.1.177-r0-linux-amd64.tar.zst
readonly media="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
readonly home="$(realpath -e -- "$HOME")"
readonly work="$home/printingbg-recovery" bin="$home/printingbg-recovery/runtime/bin"
export PGDATA="$work/pgdata" PGPASSFILE="$work/pgpass"
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGOPTIONS PGSERVICE PGSERVICEFILE
die(){ printf 'STOP %s\n' "$*" >&2; exit 1; }
trap 'printf "Stopped at line %s. PostgreSQL logs are inside the encrypted guest.\n" "$LINENO" >&2' ERR

[[ "$(id -un)" == recovery && $EUID -ne 0 ]] || die 'Run as recovery'
grep -q '^VERSION_ID="24.04"$' /etc/os-release && [[ "$(uname -m)" == x86_64 ]] || die 'Expected Ubuntu 24.04 amd64'
command -v python3 >/dev/null || die 'python3 is missing'
findmnt -no OPTIONS --target "$media" | tr ',' '\n' | grep -Fx ro >/dev/null || die 'Setup ISO must be read-only'
[[ "$(ip -o link show | awk -F ': ' '{print $2}')" == lo ]] || die 'Unexpected network interface'
[[ -z "$(ip -4 route show default)" && -z "$(ip -6 route show default)" ]] || die 'Unexpected default route'
source_dev="$(findmnt -no SOURCE --target "$home")"
[[ "$source_dev" == /dev/* ]] || die 'Unexpected guest home device'
lsblk -snr -o FSTYPE,FSVER "$source_dev" | grep -E '^crypto_LUKS[[:space:]]+2[[:space:]]*$' >/dev/null || die 'No LUKS2 ancestor for guest home'
[[ ! -L "$work" ]] || die 'Unexpected work symlink'
mkdir -p -m 700 -- "$work"
[[ "$(stat -c '%u:%a' -- "$work")" == "$(id -u):700" && "$(findmnt -no SOURCE --target "$work")" == "$source_dev" ]] || die 'Workspace ownership or volume differs'
[[ ! -e "$work/state-restored" ]] || die 'Restore already recorded'
for item in "$work/runtime" "$PGDATA" "$PGPASSFILE" "$work/postgres.log" "$work/setup-ready"; do
  [[ ! -L "$item" ]] || die 'Unexpected workspace symlink'
done

if [[ ! -x "$bin/postgres" ]]; then
  [[ ! -e "$work/runtime" ]] || die 'Runtime directory is incomplete'
  printf '%s  %s\n' 'f18937fd337a88c7dd0fb9672d17ec1b75e126f364d82324e30655ebe35ce20b' "$media/$bundle" | sha256sum --check --status
  partial="$(mktemp -d "$work/runtime.XXXXXX")"
  # A tar.zst is used directly where zstd is installed. The optical build can
  # additionally supply a verified plain tar for an Ubuntu install without zstd.
  if command -v zstd >/dev/null; then
    tar --zstd -xf "$media/$bundle" -C "$partial"
  else
    (cd "$media" && sha256sum --check --status RUNTIME-TAR.SHA256)
    tar -xf "$media/runtime.tar" -C "$partial"
  fi
  [[ -x "$partial/bin/postgres" ]] || die 'Runtime extraction incomplete'
  mv -- "$partial" "$work/runtime"
fi
"$bin/postgres" --version | grep -E '^postgres \(PostgreSQL\) 17([.]|$)'
if [[ ! -d "$PGDATA" ]]; then
  [[ ! -e "$PGPASSFILE" ]] || die 'Unexpected pre-existing local password file'
  pass="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
  "$bin/initdb" -D "$PGDATA" -U "$operator" --encoding=UTF8 --locale=C --auth=scram-sha-256 --pwfile=<(printf '%s\n' "$pass")
  printf '127.0.0.1:%s:*:%s:%s\n' "$port" "$operator" "$pass" > "$PGPASSFILE"
  unset pass
  cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = '127.0.0.1'
port = 55433
unix_socket_directories = ''
shared_preload_libraries = 'pg_cron,pg_stat_statements'
cron.database_name = 'printingbg_restore_rehearsal'
cron.launch_active_jobs = off
CONF
fi
[[ -f "$PGPASSFILE" && "$(stat -c '%u:%a' -- "$PGPASSFILE")" == "$(id -u):600" ]] || die 'Local credential file invalid'
for setting in "listen_addresses:127.0.0.1" "port:$port" "unix_socket_directories:"; do
  [[ "$("$bin/postgres" -D "$PGDATA" -C "${setting%%:*}")" == "${setting#*:}" ]] || die 'Unsafe PostgreSQL configuration'
done
"$bin/pg_ctl" -D "$PGDATA" status >/dev/null || "$bin/pg_ctl" -D "$PGDATA" -l "$work/postgres.log" -w start
client=(-w -h 127.0.0.1 -p "$port" -U "$operator")
sql(){ "$bin/psql" -X "${client[@]}" -v ON_ERROR_STOP=1 "$@"; }
[[ "$(sql -d postgres -Atc "select inet_server_addr() = inet '127.0.0.1' and inet_server_port()=55433 and current_setting('cron.launch_active_jobs')='off' and current_setting('cron.database_name')='$db'")" == t ]] || die 'Unexpected endpoint or cron state'
ss -H -ltn | awk '$4 ~ /:55433$/ {if($4 != "127.0.0.1:55433") exit 2; found=1} END{if(!found) exit 1}' || die 'Unexpected socket listener'
if [[ "$(sql -d postgres -Atc "select count(*) from pg_database where datname='$db'")" == 0 ]]; then
  "$bin/createdb" "${client[@]}" --template=template0 "$db"
fi
[[ "$(sql -d "$db" -Atc "select count(*) from pg_namespace where nspname in ('auth','storage','vault','cron')")" == 0 ]] || die 'Recovery target is not empty'

sql -d postgres -q <<'SQL'
DO $roles$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['anon','authenticated','service_role','authenticator','postgres','supabase_admin',
    'supabase_auth_admin','supabase_storage_admin','supabase_realtime_admin','supabase_replication_admin',
    'supabase_read_only_user','dashboard_user','pgbouncer'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname=name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', name);
    ELSIF EXISTS (SELECT FROM pg_roles WHERE rolname=name AND rolcanlogin) THEN
      RAISE EXCEPTION 'Unexpected login role: %', name;
    END IF;
  END LOOP;
  ALTER ROLE service_role BYPASSRLS;
END
$roles$;
SQL
sql -d "$db" -q <<'SQL'
BEGIN;
CREATE SCHEMA vault;
CREATE EXTENSION pg_cron VERSION '1.6.4';
CREATE EXTENSION supabase_vault WITH SCHEMA vault VERSION '0.3.1';
CREATE EXTENSION pg_stat_statements VERSION '1.11';
CREATE EXTENSION pg_trgm VERSION '1.6';
CREATE EXTENSION pgcrypto VERSION '1.3';
CREATE EXTENSION "uuid-ossp" VERSION '1.1';
DO $smoke$
BEGIN
 IF (SELECT extversion FROM pg_extension WHERE extname='plpgsql') <> '1.0'
   OR similarity('synthetic','synthetic') <> 1
   OR (SELECT count(*) FROM cron.job) <> 0 THEN
   RAISE EXCEPTION 'Extension smoke failed';
 END IF;
END
$smoke$;
SELECT extname, extversion FROM pg_extension ORDER BY extname;
ROLLBACK;
SQL
probe="printingbg_probe_$$"
copy="${probe}_copy"
tmp="$(mktemp -d "$work/synthetic.XXXXXX")"
cleanup_probe(){
  "$bin/dropdb" "${client[@]}" --if-exists "$copy" >/dev/null 2>&1 || true
  "$bin/dropdb" "${client[@]}" --if-exists "$probe" >/dev/null 2>&1 || true
  rm -f -- "$tmp/probe.dump"
  rmdir -- "$tmp" 2>/dev/null || true
}
trap cleanup_probe EXIT
"$bin/createdb" "${client[@]}" "$probe"
"$bin/createdb" "${client[@]}" "$copy"
sql -d "$probe" -qc "create table public.probe(id integer primary key); insert into public.probe values (42)"
"$bin/pg_dump" "${client[@]}" --format=custom --file="$tmp/probe.dump" "$probe"
"$bin/pg_restore" "${client[@]}" --single-transaction --exit-on-error --dbname="$copy" "$tmp/probe.dump"
[[ "$(sql -d "$copy" -Atc 'select id from public.probe')" == 42 ]] || die 'Synthetic restore check failed'
printf 'PASS VM isolation, LUKS2, PostgreSQL 17 extensions and synthetic restore\n' | tee "$work/setup-ready"
