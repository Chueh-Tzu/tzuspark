-- TzuSpark news date, pin, photo, file, and optional links.
-- Run this in the TzuSpark Supabase SQL editor after schema.sql.

alter table public.news add column if not exists news_date date;
alter table public.news add column if not exists is_top boolean not null default false;
alter table public.news add column if not exists photo_url text not null default '';
alter table public.news add column if not exists file_url text not null default '';
alter table public.news add column if not exists file_name text not null default '';
alter table public.news add column if not exists url_zh text not null default '';
alter table public.news add column if not exists url_en text not null default '';

update public.news
   set news_date = (created_at at time zone 'Asia/Taipei')::date
 where news_date is null;

alter table public.news alter column news_date set default ((now() at time zone 'Asia/Taipei')::date);
alter table public.news alter column news_date set not null;

create index if not exists news_list_idx on public.news (published, is_top desc, news_date desc, created_at desc);
