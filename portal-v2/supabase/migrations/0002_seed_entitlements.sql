insert into entitlements (tier, resource_kind, resource_id) values
  ('free','model','dcf'), ('free','skill','*'),
  ('pro','model','*'), ('pro','skill','*'),
  ('admin','model','*'), ('admin','skill','*')
on conflict do nothing;
