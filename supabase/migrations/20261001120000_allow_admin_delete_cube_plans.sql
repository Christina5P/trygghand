begin;

drop policy if exists cube_plans_admin_delete on public.cube_plans;
create policy cube_plans_admin_delete
  on public.cube_plans
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.is_admin = true
    )
  );

commit;
