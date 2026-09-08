-- Fresh-test only. No public file URLs; session-scoped access.
begin;
create table public.unit_materials (
 id uuid primary key default extensions.gen_random_uuid(),
 course_id text not null check(char_length(course_id) between 1 and 100),
 unit_id text not null check(char_length(unit_id) between 1 and 100),
 teacher_message text not null default '' check(char_length(teacher_message)<=5000),
 storage_path text check(storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|ppt|pptx)$'),
 original_name text check(char_length(original_name) between 1 and 160),
 mime_type text check(mime_type in ('application/pdf','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation')),
 uploaded_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now(),
 unique(course_id,unit_id),
 check((storage_path is null and original_name is null and mime_type is null) or (storage_path is not null and original_name is not null and mime_type is not null))
);
alter table public.unit_materials enable row level security;
revoke all on public.unit_materials from anon,authenticated;
grant select,insert,update on public.unit_materials to authenticated;
grant all on public.unit_materials to service_role;
create policy materials_read on public.unit_materials for select to authenticated
 using(public.codingssok_is_teacher_or_admin() or public.codingssok_is_active_student_user(auth.uid()));
create policy materials_insert on public.unit_materials for insert to authenticated
 with check(public.codingssok_is_teacher_or_admin() and uploaded_by=auth.uid());
create policy materials_update on public.unit_materials for update to authenticated
 using(public.codingssok_is_teacher_or_admin())
 with check(public.codingssok_is_teacher_or_admin() and uploaded_by=auth.uid());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('growth-course-materials','growth-course-materials',false,10485760,array['application/pdf','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation']);
create policy materials_object_upload on storage.objects for insert to authenticated
 with check(bucket_id='growth-course-materials' and public.codingssok_is_teacher_or_admin() and split_part(name,'/',1)=auth.uid()::text);
create policy materials_object_read on storage.objects for select to authenticated
 using(bucket_id='growth-course-materials' and (public.codingssok_is_teacher_or_admin() or
 (public.codingssok_is_active_student_user(auth.uid()) and exists(select 1 from public.unit_materials m where m.storage_path=name))));
create policy materials_object_cleanup on storage.objects for delete to authenticated
 using(bucket_id='growth-course-materials' and public.codingssok_is_teacher_or_admin() and split_part(name,'/',1)=auth.uid()::text);
comment on table public.unit_materials is 'Shared curriculum materials for active students. Never store personal student feedback here. Private storage, no external viewer.';
commit;
