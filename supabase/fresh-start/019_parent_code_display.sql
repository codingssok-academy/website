-- Parent-code display for approved administrators. Validate in a fresh TEST DB first.
-- Existing hashes cannot be recovered: only future issue/reissue calls save a copy.
-- No student-login password is saved reversibly. No public table gains a PIN column.
begin;

create table private.parent_code_display_key (
    singleton boolean primary key default true check (singleton),
    secret text not null
);
insert into private.parent_code_display_key(singleton, secret)
values (true, encode(extensions.gen_random_bytes(32), 'hex'));

create table private.parent_code_display (
    student_id uuid primary key,
    purpose text not null default 'parent_access' check (purpose = 'parent_access'),
    encrypted_code bytea not null,
    credential_hash text not null,
    foreign key (student_id, purpose)
        references private.student_access_credentials(student_id, purpose) on delete cascade
);
alter table private.parent_code_display_key enable row level security;
alter table private.parent_code_display enable row level security;
revoke all on private.parent_code_display_key, private.parent_code_display
    from public, anon, authenticated, service_role;

-- Replace via a NEW migration; preserve the original hashing/authentication contract.
create or replace function public.codingssok_issue_student_access_code(
    p_student_id uuid, p_purpose text, p_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_hash text; v_key text;
begin
    if auth.role() is distinct from 'service_role' then
        raise exception 'service role required' using errcode = '42501';
    end if;
    if p_purpose is null or p_code is null
       or p_purpose not in ('student_login', 'parent_access')
       or (p_purpose = 'student_login' and p_code !~ '^[0-9]{4}$')
       or (p_purpose = 'parent_access' and p_code !~ '^[0-9]{5}$') then
        raise exception 'invalid access code' using errcode = '22023';
    end if;
    if not exists (select 1 from public.students s
                   where s.id = p_student_id and s.status <> 'deactivated') then
        raise exception 'active student not found';
    end if;

    v_hash := extensions.crypt(p_code, extensions.gen_salt('bf', 10));
    insert into private.student_access_credentials(student_id, purpose, secret_hash, created_by)
    values (p_student_id, p_purpose, v_hash, auth.uid())
    on conflict (student_id, purpose) do update
    set secret_hash = excluded.secret_hash, created_by = auth.uid(), updated_at = now();

    if p_purpose = 'parent_access' then
        select k.secret into strict v_key from private.parent_code_display_key k where k.singleton;
        insert into private.parent_code_display(student_id, encrypted_code, credential_hash)
        values (p_student_id, extensions.pgp_sym_encrypt(p_code, v_key, 'cipher-algo=aes256'), v_hash)
        on conflict (student_id) do update
        set encrypted_code = excluded.encrypted_code, credential_hash = excluded.credential_hash;
    end if;
end;
$$;

-- p_actor_id is supplied by the server from auth.getUser(), never from request input.
create function public.codingssok_admin_list_parent_code_display(p_actor_id uuid)
returns table (student_id uuid, code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_key text;
begin
    if auth.role() is distinct from 'service_role' then
        raise exception 'service role required' using errcode = '42501';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_actor_id
                   and p.role = 'admin' and p.approval_status = 'approved') then
        return;
    end if;
    select k.secret into strict v_key from private.parent_code_display_key k where k.singleton;
    return query
    select d.student_id, extensions.pgp_sym_decrypt(d.encrypted_code, v_key)
    from private.parent_code_display d
    join private.student_access_credentials c
      on c.student_id = d.student_id and c.purpose = 'parent_access'
     and c.secret_hash = d.credential_hash
    join public.students s on s.id = d.student_id and s.status = 'active';
end;
$$;

revoke all on function public.codingssok_issue_student_access_code(uuid, text, text)
    from public, anon, authenticated;
revoke all on function public.codingssok_admin_list_parent_code_display(uuid)
    from public, anon, authenticated;
grant execute on function public.codingssok_issue_student_access_code(uuid, text, text) to service_role;
grant execute on function public.codingssok_admin_list_parent_code_display(uuid) to service_role;

comment on table private.parent_code_display is
    'Encrypted parent-only codes for approved admin display. Hash authentication remains unchanged.';
comment on table private.parent_code_display_key is
    'Database-owner-only encryption key. Full database owner/backups must remain trusted and protected.';
commit;
