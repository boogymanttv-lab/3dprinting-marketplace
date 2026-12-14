#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C
readonly db=printingbg_restore_rehearsal work="$(realpath -e "$HOME")/printingbg-recovery"
readonly bin="$work/runtime/bin"
readonly media="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
export PGPASSFILE="$work/pgpass"
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGOPTIONS PGSERVICE PGSERVICEFILE
die(){ printf 'STOP %s\n' "$*" >&2; exit 1; }
[[ "$(id -un)" == recovery && $EUID -ne 0 && -f "$work/setup-ready" && ! -e "$work/state-restored" ]] || die 'Verified setup and fresh restore required'
[[ "$(ip -o link show | awk -F ': ' '{print $2}')" == lo && -z "$(ip -4 route show default)" && -z "$(ip -6 route show default)" ]] || die 'Network isolation failed'
source_dev="$(findmnt -no SOURCE --target "$work")"
lsblk -snr -o FSTYPE,FSVER "$source_dev" | grep -E '^crypto_LUKS[[:space:]]+2[[:space:]]*$' >/dev/null || die 'LUKS2 check failed'
findmnt -no OPTIONS --target "$media" | tr ',' '\n' | grep -Fx ro >/dev/null || die 'Use the read-only transfer ISO'
command -v gpg >/dev/null || die 'Offline GnuPG package required'
client=(-w -h 127.0.0.1 -p 55433 -U printingbg_restore_operator)
sql(){ "$bin/psql" -X "${client[@]}" -d "$db" -v ON_ERROR_STOP=1 "$@"; }
[[ "$(sql -Atc "select inet_server_addr()=inet '127.0.0.1' and inet_server_port()=55433 and current_setting('cron.launch_active_jobs')='off' and not exists(select from pg_namespace where nspname in ('auth','storage','cron','vault'))")" == t ]] || die 'Check endpoint, cron state and target emptiness'
incoming="$work/incoming"
[[ ! -e "$incoming" ]] || die 'Previous restore artifacts exist. Review before retrying.'
mkdir -m 700 -- "$incoming" "$incoming/gpg"
printf 'Transfer passphrase: ' >/dev/tty
IFS= read -rs pass </dev/tty
printf '\n' >/dev/tty
[[ -n "$pass" ]] || die 'Passphrase is empty'
printf '%s\n' "$pass" | gpg --no-options --homedir "$incoming/gpg" --batch --pinentry-mode loopback --passphrase-fd 0   --output "$incoming/rehearsal.tar" --decrypt "$media/rehearsal.tar.gpg"
unset pass
python3 - "$incoming" <<'PYTHON'
import hashlib, json, pathlib, re, sys, tarfile
root=pathlib.Path(sys.argv[1])
files={'database.sql','database-manifest.json','storage-manifest.json','REHEARSAL-MANIFEST.json'}
with tarfile.open(root/'rehearsal.tar') as archive:
    entries=archive.getmembers()
    seen=set()
    for entry in entries:
        name=entry.name
        if entry.isdir() and name in ('storage','storage/'):
            continue
        if not entry.isfile() or not (name in files or re.fullmatch(r'storage/[a-f0-9]{64}',name)) or name in seen:
            raise SystemExit('Unexpected or duplicated bundle member')
        seen.add(name)
    if not files <= seen:
        raise SystemExit('Required restore bundle file missing')
    archive.extractall(root, filter='data')
load=lambda name: json.loads((root/name).read_text(encoding='utf-8-sig'))
def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()
restore=load('REHEARSAL-MANIFEST.json')
db=load('database-manifest.json')
storage=load('storage-manifest.json')
if db['project']!='gyzjiwuaczfjrkztwjzm' or db['project']!=storage['project'] or db['sha256']!=restore['sourceArchiveSha256']:
    raise SystemExit('Wrong source project or archive')
if digest(root/'database.sql') != restore['sqlSha256']:
    raise SystemExit('SQL SHA-256 mismatch')
members=storage['objects']
expected={obj['relativePath'] for obj in members}
if seen-files!=expected or len(members)!=len(expected) or len(members)!=int(db['counts']['storage_objects']):
    raise SystemExit('Unexpected Storage inventory')
for obj in members:
    path=root/obj['relativePath']
    if path.stat().st_size!=obj['size'] or digest(path)!=obj['sha256']:
        raise SystemExit('Storage size or SHA-256 mismatch')
print(f'PASS encrypted transfer and {len(members)} Storage hashes')
PYTHON
# Supabase event triggers are owned by this role in the archive. Keep it
# NOLOGIN on the isolated VM, with its source privileges for ownership fidelity.
sql -qc 'ALTER ROLE supabase_admin NOLOGIN SUPERUSER BYPASSRLS; ALTER ROLE postgres NOLOGIN BYPASSRLS;'
sql --single-transaction --file="$incoming/database.sql" >"$work/restore.log" 2>&1 ||
  die 'SQL restore rolled back. Inspect ~/printingbg-recovery/restore.log inside the VM.'
touch "$work/state-restored"
sql -At >"$work/verification.json" <<'SQL'
SELECT json_build_object(
 'auth_users',(select count(*) from auth.users),
 'profiles',(select count(*) from public.profiles),
 'shops',(select count(*) from public.shops),
 'listings',(select count(*) from public.listings),
 'orders',(select count(*) from public.orders),
 'order_items',(select count(*) from public.order_items),
 'messages',(select count(*) from public.messages),
 'credit_transactions',(select count(*) from public.credit_transactions),
 'storage_objects',(select count(*) from storage.objects),
 'storage_buckets',(select count(*) from storage.buckets),
 'cron_jobs',(select count(*) from cron.job),
 'extensions',(select json_object_agg(extname,extversion) from pg_extension),
 'authorization',
  current_setting('cron.launch_active_jobs')='off'
  and (select relrowsecurity from pg_class where oid='public.profiles'::regclass)
  and (select relrowsecurity from pg_class where oid='public.orders'::regclass)
  and has_column_privilege('anon','public.profiles','full_name','SELECT')
  and not has_column_privilege('anon','public.profiles','email','SELECT')
  and not has_column_privilege('authenticated','public.profiles','email','SELECT')
  and not has_any_column_privilege('authenticated','public.orders','INSERT')
  and not has_any_column_privilege('authenticated','public.order_items','INSERT')
  and has_table_privilege('service_role','public.orders','INSERT')
  and to_regprocedure('public.place_verified_offline_order(jsonb,jsonb,uuid,text)') is not null
  and to_regprocedure('public.read_own_profile_settings()') is not null
);
SQL
python3 - "$incoming/database-manifest.json" "$work/verification.json" <<'PYTHON'
import json,sys
source, result=[json.load(open(name,encoding='utf-8-sig')) for name in sys.argv[1:]]
for key, actual in result.items():
    if key in source['counts'] and int(source['counts'][key])!=actual:
        raise SystemExit('Aggregate mismatch for '+key)
expected={'pg_cron':'1.6.4','supabase_vault':'0.3.1','pg_stat_statements':'1.11','pg_trgm':'1.6','pgcrypto':'1.3','uuid-ossp':'1.1','plpgsql':'1.0'}
if any(result['extensions'].get(key)!=value for key,value in expected.items()) or result['cron_jobs']!=0 or not result['authorization']:
    raise SystemExit('Extension or security verification failed')
print('PASS approved database counts, extensions, authorization, empty cron and Storage files')
PYTHON
rm -- "$incoming/database.sql" "$incoming/rehearsal.tar"
