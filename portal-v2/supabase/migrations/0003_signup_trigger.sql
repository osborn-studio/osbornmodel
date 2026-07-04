create or replace function handle_new_user() returns trigger language plpgsql security definer as $$
begin insert into public.profiles (id) values (new.id) on conflict do nothing; return new; end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
