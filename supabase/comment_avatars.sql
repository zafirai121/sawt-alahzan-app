-- صورة كاتب التعليق بجانب اسمه (تطبيق الويب وأندرويد)
-- ─────────────────────────────────────────────────────────────────────────────
-- يضيف عمود avatar إلى ما تعيده track_comments_page وadd_track_comment (من social.sql):
-- رابط صورة حساب الكاتب، https فقط، أو null (تعرض الواجهة الحرف الأول من اسمه).
-- لا يكشف user_id، ولا يغيّر الجداول ولا صلاحياتها.
--
-- التطبيقات المثبتة قبل هذا تقرأ صفوف التعليقات بأسماء حقولها وتتجاهل الجديد،
-- فلا تتأثر. وتغيير ما تعيده الدالة يتطلب حذفها وإنشاءها من جديد، والكل في
-- معاملة واحدة: لا لحظة تكون فيها الدالة غائبة.
--
-- مصدر الصورة، بترتيب تطبيق الويب نفسه (avatarUrl في src/main.js):
--   profiles.avatar_url ← custom_avatar_url ← avatar_url ← picture (بيانات تسجيل الدخول)

begin;

-- ─── صورة حساب آمنة للعرض (داخلية: لا تُمنح لأحد) ──────────────────────────
create or replace function public.safe_avatar(p_user uuid)
returns text language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_url text;
begin
  select coalesce(nullif(btrim(p.avatar_url), ''),
                  nullif(btrim(u.raw_user_meta_data->>'custom_avatar_url'), ''),
                  nullif(btrim(u.raw_user_meta_data->>'avatar_url'), ''),
                  nullif(btrim(u.raw_user_meta_data->>'picture'), ''))
    into v_url
    from auth.users u left join public.profiles p on p.id = u.id
   where u.id = p_user;
  if v_url is null or char_length(v_url) > 1000 or v_url !~ '^https://[^\s"''<>\\]+$' then return null; end if;
  return v_url;
end
$$;
revoke all on function public.safe_avatar(uuid) from public, anon, authenticated;


-- ─── صفحة من تعليقات مقطع، ومعها صورة كل كاتب ──────────────────────────────
drop function public.track_comments_page(bigint, bigint, int);
create function public.track_comments_page(p_track_id bigint, p_before bigint default null, p_limit int default 20)
returns table (id bigint, body text, created_at timestamptz, author text, mine boolean, can_delete boolean, avatar text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select c.id, c.body, c.created_at, safe_display_name(c.user_id),
         c.user_id = auth.uid(), c.user_id = auth.uid() or is_admin(),
         safe_avatar(c.user_id)
    from track_comments c
   where c.track_id = p_track_id and (p_before is null or c.id < p_before)
   order by c.id desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
revoke all on function public.track_comments_page(bigint, bigint, int) from public;
grant execute on function public.track_comments_page(bigint, bigint, int) to anon, authenticated;


-- ─── إضافة تعليق، ومعه صورة كاتبه ───────────────────────────────────────────
drop function public.add_track_comment(bigint, text);
create function public.add_track_comment(p_track_id bigint, p_body text)
returns table (id bigint, body text, created_at timestamptz, author text, mine boolean, can_delete boolean, avatar text)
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
  return query select c.id, c.body, c.created_at, safe_display_name(c.user_id), true, true, safe_avatar(c.user_id)
                 from track_comments c where c.id = v_id;
end
$$;
revoke all on function public.add_track_comment(bigint, text) from public;
grant execute on function public.add_track_comment(bigint, text) to authenticated;

commit;
