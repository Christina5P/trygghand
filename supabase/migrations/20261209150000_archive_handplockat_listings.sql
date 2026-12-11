begin;

alter table public.handplockat_listings
  add column if not exists archived_at timestamptz null;

create or replace view public.handplockat_listings_public as
select
  id,
  title,
  description,
  category,
  clothingtype,
  size,
  brand,
  dimensions_mm,
  price_sek,
  cta_typ,
  bid_start_sek,
  status,
  skick,
  pickup_area,
  pickup_window,
  pickup_deadline_at,
  auction_end_at,
  payment_method,
  image_cutout,
  images_cutout,
  created_at
from public.handplockat_listings
where status in ('available', 'reserved')
  and archived_at is null;

grant select on public.handplockat_listings_public to anon;
grant select on public.handplockat_listings_public to authenticated;

commit;
