-- ═══════════════════════════════════════════════════════════════════════════
-- صوت الأحزان: الإعجابات والتعليقات واسم الرافع وربط الرادود
-- شُغّل في Supabase → SQL Editor بتاريخ 2026-12-14، وهذه نسخته كما شُغّل للتوثيق
-- (آمن لإعادة التشغيل: create or replace، if not exists، drop trigger if exists)
--
-- المبدأ: الجدولان مغلقان أمام القراءة والكتابة المباشرة (RLS مفعّل بلا سياسات)، وكل
-- شيء يمر عبر دوال قليلة مضبوطة. فلا يصل أحد إلى user_id أو أي بيانات خاصة، ولا يُعرض
-- إلا الاسم الظاهر بعد تنقيته، ويُفحص فيها المالك والمدير وحدود الإرسال.
--
-- العمود القديم audio_library.likes_count: لا تقرؤه هذه الدوال ولا تكتبه، ولا يستخدمه
-- تطبيق الويب ولا تطبيق الهاتف. عدد الإعجابات يأتي من track_likes عبر track_social.
-- يُترك كما هو الآن؛ ولا يُحذف إلا بعد التأكد أن الموقع لا يقرؤه.
--
-- يستخدمها تطبيق الويب: src/social.js وsrc/main.js (المشغل، وقائمة خيارات المقطع، والتعليقات)
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── من هو المدير، ومن هو صاحب حساب حقيقي ─────────────────────────────────
-- المدير: app_metadata.role = 'admin' في رمز الجلسة، كما يتحقق منه الموقع والتطبيقات.
-- app_metadata لا يكتبه إلا الخادم، فلا يستطيع مستخدم منح نفسه الصلاحية.
create or replace function public.is_admin()
returns boolean language sql stable
as $$ select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' $$;

-- حساب حقيقي: مسجّل الدخول وليس جلسة ضيف مجهولة (is_anonymous)
create or replace function public.is_member()
returns boolean language sql stable
as $$ select auth.uid() is not null and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false $$;


-- ─── الاسم الظاهر الآمن لحساب (داخلية: لا تُمنح لأحد) ──────────────────────
-- يعيد الاسم الظاهر منقّحاً، أو null إن لم يكن له اسم، أو بدا كبريد، أو كان هو الجزء الأول
-- من بريده (يحدث عند التسجيل بلا اسم: full_name = بداية البريد)
create or replace function public.safe_display_name(p_user uuid)
returns text language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_email text;
begin
  select regexp_replace(btrim(p.display_name), '\s+', ' ', 'g'), u.email
    into v_name, v_email
    from auth.users u left join public.profiles p on p.id = u.id
   where u.id = p_user;
  if v_name is null or v_name = '' or v_name like '%@%' then return null; end if;
  if v_email is not null and lower(v_name) = lower(split_part(v_email, '@', 1)) then return null; end if;
  return left(v_name, 40);
end
$$;
revoke all on function public.safe_display_name(uuid) from public, anon, authenticated;


-- ─── الإعجابات ─────────────────────────────────────────────────────────────
create table if not exists public.track_likes (
  track_id   bigint      not null references public.audio_library (id) on delete cascade,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (track_id, user_id)
);
create index if not exists track_likes_user on public.track_likes (user_id);
alter table public.track_likes enable row level security;
revoke all on public.track_likes from anon, authenticated;


-- ─── التعليقات ─────────────────────────────────────────────────────────────
create table if not exists public.track_comments (
  id         bigint generated always as identity primary key,
  track_id   bigint      not null references public.audio_library (id) on delete cascade,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  body       text        not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists track_comments_track on public.track_comments (track_id, id desc);
create index if not exists track_comments_user on public.track_comments (user_id, created_at desc);
alter table public.track_comments enable row level security;
revoke all on public.track_comments from anon, authenticated;


-- ─── ما يحتاجه المشغل لمقطع واحد، في طلب واحد ─────────────────────────────
-- uploader: الاسم الظاهر الآمن لرافعه إن كان مستخدماً (لا المدير، ولا مقطعاً قديماً بلا رافع)
-- by_user: المقطع من رفع مستخدم (ليُعرض بديل نظيف حين لا يكون له اسم ظاهر)
create or replace function public.track_social(p_track_id bigint)
returns json language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_uploader uuid;
  v_admin boolean;
begin
  select a.user_id, coalesce(u.raw_app_meta_data ->> 'role', '') = 'admin'
    into v_uploader, v_admin
    from audio_library a left join auth.users u on u.id = a.user_id
   where a.id = p_track_id;
  return json_build_object(
    'by_user',  v_uploader is not null and not coalesce(v_admin, true),
    'uploader', case when v_uploader is not null and not coalesce(v_admin, true) then safe_display_name(v_uploader) end,
    'likes',    (select count(*) from track_likes where track_id = p_track_id),
    'comments', (select count(*) from track_comments where track_id = p_track_id),
    'liked',    exists (select 1 from track_likes where track_id = p_track_id and user_id = auth.uid())
  );
end
$$;
revoke all on function public.track_social(bigint) from public;
grant execute on function public.track_social(bigint) to anon, authenticated;


-- ─── إعجاب أو إلغاؤه (حساب حقيقي فقط)، ويعيد العدد الجديد ──────────────────
create or replace function public.set_track_like(p_track_id bigint, p_on boolean)
returns json language plpgsql volatile security definer set search_path = public, pg_temp
as $$
begin
  if not is_member() then raise exception 'sign in' using errcode = '42501'; end if;
  if p_on then
    insert into track_likes (track_id, user_id) values (p_track_id, auth.uid()) on conflict do nothing;
  else
    delete from track_likes where track_id = p_track_id and user_id = auth.uid();
  end if;
  return json_build_object(
    'likes', (select count(*) from track_likes where track_id = p_track_id),
    'liked', p_on
  );
end
$$;
revoke all on function public.set_track_like(bigint, boolean) from public;
grant execute on function public.set_track_like(bigint, boolean) to authenticated;


-- ─── صفحة من تعليقات مقطع: الأحدث أولاً، ٢٠ في كل مرة ─────────────────────
-- author: الاسم الظاهر الآمن، أو null (تعرضه الواجهة «مستخدم»)
-- mine / can_delete: لإظهار زر الحذف لصاحبه وللمدير، دون كشف user_id
create or replace function public.track_comments_page(p_track_id bigint, p_before bigint default null, p_limit int default 20)
returns table (id bigint, body text, created_at timestamptz, author text, mine boolean, can_delete boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select c.id, c.body, c.created_at, safe_display_name(c.user_id),
         c.user_id = auth.uid(), c.user_id = auth.uid() or is_admin()
    from track_comments c
   where c.track_id = p_track_id and (p_before is null or c.id < p_before)
   order by c.id desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
revoke all on function public.track_comments_page(bigint, bigint, int) from public;
grant execute on function public.track_comments_page(bigint, bigint, int) to anon, authenticated;


-- ─── إضافة تعليق (حساب حقيقي، ٥٠٠ حرف، وحدّ للإرسال) ─────────────────────
create or replace function public.add_track_comment(p_track_id bigint, p_body text)
returns table (id bigint, body text, created_at timestamptz, author text, mine boolean, can_delete boolean)
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
begin
  if not is_member() then raise exception 'sign in' using errcode = '42501'; end if;
  if char_length(v_body) not between 1 and 500 then raise exception 'length' using errcode = '22001'; end if;
  if not exists (select 1 from audio_library a where a.id = p_track_id) then raise exception 'no track' using errcode = 'P0002'; end if;
  -- حدّ للإرسال: ٥ تعليقات في الدقيقة و٥٠ في اليوم لكل حساب
  if (select count(*) from track_comments c where c.user_id = auth.uid() and c.created_at > now() - interval '1 minute') >= 5
     or (select count(*) from track_comments c where c.user_id = auth.uid() and c.created_at > now() - interval '1 day') >= 50 then
    raise exception 'too many' using errcode = '54000';
  end if;
  insert into track_comments (track_id, user_id, body) values (p_track_id, auth.uid(), v_body) returning track_comments.id into v_id;
  return query select c.id, c.body, c.created_at, safe_display_name(c.user_id), true, true
                 from track_comments c where c.id = v_id;
end
$$;
revoke all on function public.add_track_comment(bigint, text) from public;
grant execute on function public.add_track_comment(bigint, text) to authenticated;


-- ─── حذف تعليق: صاحبه، أو المدير لأي تعليق فوراً ───────────────────────────
create or replace function public.delete_track_comment(p_id bigint)
returns boolean language plpgsql volatile security definer set search_path = public, pg_temp
as $$
begin
  if not is_member() then raise exception 'sign in' using errcode = '42501'; end if;
  delete from track_comments c where c.id = p_id and (c.user_id = auth.uid() or is_admin());
  return found;
end
$$;
revoke all on function public.delete_track_comment(bigint) from public;
grant execute on function public.delete_track_comment(bigint) to authenticated;


-- ─── ربط الرادود عند الإضافة (احتياط في الخادم لكل التطبيقات، ومنها نسخ الهاتف القديمة) ───
-- التطبيق يرسل reciter_id بنفسه؛ وإن جاء فارغاً يُربط هنا بمطابقة الاسم تماماً
create or replace function public.audio_library_link_reciter()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.reciter_id is null and nullif(btrim(new.reciter_name), '') is not null then
    select r.id into new.reciter_id from reciters r where r.name = btrim(new.reciter_name) order by r.id limit 1;
  end if;
  return new;
end
$$;
drop trigger if exists audio_library_link_reciter on public.audio_library;
create trigger audio_library_link_reciter
  before insert on public.audio_library
  for each row execute function public.audio_library_link_reciter();
