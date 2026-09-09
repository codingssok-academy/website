-- Fresh database only. Approved administrators manage linked pending students.
begin;

create function public.growth_api_signup_requests()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
    if not public.codingssok_is_admin() then
        raise exception 'Administrator required' using errcode = '42501';
    end if;
    return coalesce((select jsonb_agg(row_data) from (
        select p.id, p.display_name as name, p.role, p.birth_date as "birthDate",
               p.created_at as "createdAt", p.email
        from public.profiles p
        where p.role = 'student' and p.approval_status = 'pending'
          and exists (select 1 from public.students s where s.auth_user_id = p.id and s.status = 'pending')
        order by p.created_at limit 100
    ) row_data), '[]'::jsonb);
end;
$$;

create function public.growth_api_decide_signup(p_user_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
    v_student_id uuid;
begin
    if not public.codingssok_is_admin() then
        raise exception 'Administrator required' using errcode = '42501';
    end if;
    if p_action is null or p_action not in ('approve', 'reject') then
        raise exception 'Invalid action' using errcode = '22023';
    end if;
    perform 1 from public.profiles p
        where p.id = p_user_id and p.role = 'student' and p.approval_status = 'pending'
        for update;
    if not found then
        raise exception 'Pending student required' using errcode = '22023';
    end if;
    select s.id into v_student_id from public.students s
        where s.auth_user_id = p_user_id and s.status = 'pending' for update;
    if not found then
        raise exception 'Linked pending student required' using errcode = '22023';
    end if;
    update public.profiles set approval_status = case when p_action = 'approve' then 'approved' else 'rejected' end,
        updated_at = now() where id = p_user_id;
    update public.students set status = case when p_action = 'approve' then 'active' else 'deactivated' end,
        updated_at = now() where id = v_student_id;
end;
$$;

revoke all on function public.growth_api_signup_requests() from public, anon;
revoke all on function public.growth_api_decide_signup(uuid, text) from public, anon;
grant execute on function public.growth_api_signup_requests() to authenticated;
grant execute on function public.growth_api_decide_signup(uuid, text) to authenticated;
commit;
