-- AlliDesk Practice Report aggregates.
-- File only. Do not apply this migration to a live Supabase project until G approves.
-- SECURITY INVOKER so existing RLS and tenant membership still apply.

create or replace function public.get_practice_report(
  p_tenant_id uuid,
  p_start date,
  p_end date,
  p_prev_start date,
  p_prev_end date,
  p_therapist_profile_id uuid default null,
  p_practice_location_id uuid default null,
  p_time_zone text default 'Africa/Johannesburg'
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_time_zone text := coalesce(nullif(btrim(p_time_zone), ''), 'Africa/Johannesburg');
  v_today date := (timezone(v_time_zone, now()))::date;
  v_bucket text;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to view the practice report';
  end if;

  if p_tenant_id is null or p_start is null or p_end is null or p_prev_start is null or p_prev_end is null then
    raise exception 'Practice report date range is required';
  end if;

  if p_end < p_start or p_prev_end < p_prev_start then
    raise exception 'Practice report date range is invalid';
  end if;

  if not (
    public.has_tenant_role(p_tenant_id, array['admin', 'finance'])
    or public.is_super_admin()
  ) then
    raise exception 'Not allowed to view the practice report';
  end if;

  v_bucket := case
    when (p_end - p_start) <= 45 then 'day'
    when (p_end - p_start) <= 180 then 'week'
    else 'month'
  end;

  with issued_invoices as (
    select
      i.id,
      i.invoice_status,
      i.payment_status,
      i.total_amount,
      i.amount_paid,
      i.balance_due,
      i.due_date,
      i.invoice_date,
      i.issued_at,
      i.therapist_profile_id,
      i.practice_location_id,
      i.currency_code,
      coalesce((i.issued_at at time zone v_time_zone)::date, i.invoice_date) as issued_on
    from public.invoices i
    where i.tenant_id = p_tenant_id
      and i.deleted_at is null
      and i.invoice_status not in ('draft', 'review_required', 'ready_to_confirm', 'cancelled', 'voided')
      and (
        i.issued_at is not null
        or i.invoice_status in ('confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue', 'disputed', 'written_off')
      )
      and (p_therapist_profile_id is null or i.therapist_profile_id = p_therapist_profile_id)
      and (p_practice_location_id is null or i.practice_location_id = p_practice_location_id)
  ),
  period_invoices as (
    select * from issued_invoices
    where issued_on between p_start and p_end
      and invoice_status <> 'written_off'
  ),
  prev_invoices as (
    select * from issued_invoices
    where issued_on between p_prev_start and p_prev_end
      and invoice_status <> 'written_off'
  ),
  receivable_invoices as (
    select *
    from issued_invoices
    where invoice_status not in ('paid', 'written_off')
      and payment_status <> 'paid'
      and coalesce(balance_due, 0) > 0
  ),
  period_payments as (
    select
      p.id,
      p.amount,
      p.payment_date,
      p.payment_method,
      p.therapist_profile_id,
      p.practice_location_id
    from public.payments p
    where p.tenant_id = p_tenant_id
      and p.deleted_at is null
      and p.payment_status not in ('reversed', 'failed', 'refunded')
      and p.payment_date between p_start and p_end
      and (p_therapist_profile_id is null or p.therapist_profile_id = p_therapist_profile_id)
      and (p_practice_location_id is null or p.practice_location_id = p_practice_location_id)
  ),
  prev_payments as (
    select p.amount
    from public.payments p
    where p.tenant_id = p_tenant_id
      and p.deleted_at is null
      and p.payment_status not in ('reversed', 'failed', 'refunded')
      and p.payment_date between p_prev_start and p_prev_end
      and (p_therapist_profile_id is null or p.therapist_profile_id = p_therapist_profile_id)
      and (p_practice_location_id is null or p.practice_location_id = p_practice_location_id)
  ),
  scoped_bookings as (
    select
      b.id,
      b.patient_id,
      b.therapist_profile_id,
      b.practice_location_id,
      b.booking_status,
      b.start_at,
      b.duration_minutes,
      (b.start_at at time zone v_time_zone) as start_local,
      (b.start_at at time zone v_time_zone)::date as start_on
    from public.bookings b
    where b.tenant_id = p_tenant_id
      and b.deleted_at is null
      and b.start_at is not null
      and b.booking_status not in ('draft', 'rescheduled')
      and (p_therapist_profile_id is null or b.therapist_profile_id = p_therapist_profile_id)
      and (p_practice_location_id is null or b.practice_location_id = p_practice_location_id)
  ),
  period_bookings as (
    select * from scoped_bookings
    where start_on between p_start and p_end
  ),
  prev_bookings as (
    select * from scoped_bookings
    where start_on between p_prev_start and p_prev_end
  ),
  first_patient_booking as (
    select
      b.patient_id,
      min((b.start_at at time zone v_time_zone)::date) as first_on
    from public.bookings b
    where b.tenant_id = p_tenant_id
      and b.deleted_at is null
      and b.start_at is not null
      and b.booking_status not in ('draft', 'cancelled', 'rescheduled')
    group by b.patient_id
  ),
  period_patients as (
    select distinct pb.patient_id
    from period_bookings pb
    where pb.booking_status not in ('cancelled')
  ),
  prev_patients as (
    select distinct pb.patient_id
    from prev_bookings pb
    where pb.booking_status not in ('cancelled')
  ),
  bucketed_invoices as (
    select
      case
        when v_bucket = 'day' then issued_on
        when v_bucket = 'week' then date_trunc('week', issued_on::timestamp)::date
        else date_trunc('month', issued_on::timestamp)::date
      end as bucket_start,
      sum(total_amount) as invoiced
    from period_invoices
    group by 1
  ),
  bucketed_payments as (
    select
      case
        when v_bucket = 'day' then payment_date
        when v_bucket = 'week' then date_trunc('week', payment_date::timestamp)::date
        else date_trunc('month', payment_date::timestamp)::date
      end as bucket_start,
      sum(amount) as paid
    from period_payments
    group by 1
  ),
  bucketed_bookings as (
    select
      case
        when v_bucket = 'day' then start_on
        when v_bucket = 'week' then date_trunc('week', start_on::timestamp)::date
        else date_trunc('month', start_on::timestamp)::date
      end as bucket_start,
      count(*) as bookings
    from period_bookings
    group by 1
  ),
  series_keys as (
    select bucket_start from bucketed_invoices
    union
    select bucket_start from bucketed_payments
    union
    select bucket_start from bucketed_bookings
  )
  select jsonb_build_object(
    'currency_code', coalesce((select currency_code from issued_invoices limit 1), 'ZAR'),
    'time_zone', v_time_zone,
    'bucket', v_bucket,
    'kpis', jsonb_build_object(
      'revenue_invoiced', coalesce((select sum(total_amount) from period_invoices), 0),
      'revenue_invoiced_prev', coalesce((select sum(total_amount) from prev_invoices), 0),
      'payments_received', coalesce((select sum(amount) from period_payments), 0),
      'payments_received_prev', coalesce((select sum(amount) from prev_payments), 0),
      'outstanding', coalesce((select sum(balance_due) from receivable_invoices), 0),
      'bookings', coalesce((select count(*) from period_bookings), 0),
      'bookings_prev', coalesce((select count(*) from prev_bookings), 0),
      'attendance_rate', case
        when coalesce((select count(*) from period_bookings where booking_status in ('completed', 'no_show')), 0) = 0 then null
        else round(
          (
            (select count(*) from period_bookings where booking_status = 'completed')::numeric
            / (select count(*) from period_bookings where booking_status in ('completed', 'no_show'))::numeric
          ) * 100,
          1
        )
      end,
      'attendance_rate_prev', case
        when coalesce((select count(*) from prev_bookings where booking_status in ('completed', 'no_show')), 0) = 0 then null
        else round(
          (
            (select count(*) from prev_bookings where booking_status = 'completed')::numeric
            / (select count(*) from prev_bookings where booking_status in ('completed', 'no_show'))::numeric
          ) * 100,
          1
        )
      end,
      'new_patients', coalesce((
        select count(*)
        from period_patients pp
        join first_patient_booking fp on fp.patient_id = pp.patient_id
        where fp.first_on between p_start and p_end
      ), 0),
      'new_patients_prev', coalesce((
        select count(*)
        from prev_patients pp
        join first_patient_booking fp on fp.patient_id = pp.patient_id
        where fp.first_on between p_prev_start and p_prev_end
      ), 0)
    ),
    'revenue_series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'bucket_start', keys.bucket_start,
        'invoiced', coalesce(inv.invoiced, 0),
        'paid', coalesce(pay.paid, 0)
      ) order by keys.bucket_start)
      from series_keys keys
      left join bucketed_invoices inv on inv.bucket_start = keys.bucket_start
      left join bucketed_payments pay on pay.bucket_start = keys.bucket_start
    ), '[]'::jsonb),
    'bookings_series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'bucket_start', bucket_start,
        'bookings', bookings
      ) order by bucket_start)
      from bucketed_bookings
    ), '[]'::jsonb),
    'ageing', jsonb_build_object(
      'days_0_30', coalesce((select sum(balance_due) from receivable_invoices where due_date is null or due_date >= v_today or (v_today - due_date) between 1 and 30), 0),
      'days_31_60', coalesce((select sum(balance_due) from receivable_invoices where due_date < v_today and (v_today - due_date) between 31 and 60), 0),
      'days_61_90', coalesce((select sum(balance_due) from receivable_invoices where due_date < v_today and (v_today - due_date) between 61 and 90), 0),
      'days_90_plus', coalesce((select sum(balance_due) from receivable_invoices where due_date < v_today and (v_today - due_date) > 90), 0)
    ),
    'revenue_by_service', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', service_name,
        'amount', amount,
        'quantity', quantity
      ) order by amount desc)
      from (
        select
          coalesce(nullif(btrim(il.procedure_name), ''), 'Unnamed service') as service_name,
          sum(il.line_total) as amount,
          sum(il.quantity) as quantity
        from public.invoice_lines il
        join period_invoices pi on pi.id = il.invoice_id
        where il.tenant_id = p_tenant_id
          and il.deleted_at is null
        group by 1
        order by 2 desc
        limit 8
      ) services
    ), '[]'::jsonb),
    'revenue_by_therapist', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', therapist_profile_id,
        'name', therapist_name,
        'amount', amount
      ) order by amount desc)
      from (
        select
          pi.therapist_profile_id,
          coalesce(tp.display_name, 'Unassigned') as therapist_name,
          sum(pi.total_amount) as amount
        from period_invoices pi
        left join public.therapist_profiles tp
          on tp.id = pi.therapist_profile_id
         and tp.tenant_id = p_tenant_id
         and tp.deleted_at is null
        group by pi.therapist_profile_id, tp.display_name
      ) therapists
    ), '[]'::jsonb),
    'payment_methods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'method', payment_method,
        'amount', amount,
        'count', payment_count
      ) order by amount desc)
      from (
        select
          payment_method,
          sum(amount) as amount,
          count(*) as payment_count
        from period_payments
        group by payment_method
      ) methods
    ), '[]'::jsonb),
    'bookings_by_status', jsonb_build_object(
      'completed', coalesce((select count(*) from period_bookings where booking_status = 'completed'), 0),
      'cancelled', coalesce((select count(*) from period_bookings where booking_status = 'cancelled'), 0),
      'no_show', coalesce((select count(*) from period_bookings where booking_status = 'no_show'), 0),
      'scheduled', coalesce((select count(*) from period_bookings where booking_status in ('scheduled', 'confirmed', 'checked_in', 'in_progress')), 0)
    ),
    'utilisation_by_therapist', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', therapist_profile_id,
        'name', therapist_name,
        'bookings', booking_count,
        'completed', completed_count,
        'booked_hours', booked_hours
      ) order by booked_hours desc, booking_count desc)
      from (
        select
          pb.therapist_profile_id,
          coalesce(tp.display_name, 'Unassigned') as therapist_name,
          count(*) as booking_count,
          count(*) filter (where pb.booking_status = 'completed') as completed_count,
          round(coalesce(sum(pb.duration_minutes), 0)::numeric / 60, 1) as booked_hours
        from period_bookings pb
        left join public.therapist_profiles tp
          on tp.id = pb.therapist_profile_id
         and tp.tenant_id = p_tenant_id
         and tp.deleted_at is null
        where pb.booking_status <> 'cancelled'
        group by pb.therapist_profile_id, tp.display_name
      ) load_rows
    ), '[]'::jsonb),
    'heatmap', coalesce((
      select jsonb_agg(jsonb_build_object(
        'dow', dow,
        'hour', hour,
        'count', booking_count
      ) order by dow, hour)
      from (
        select
          extract(dow from start_local)::int as dow,
          extract(hour from start_local)::int as hour,
          count(*) as booking_count
        from period_bookings
        where booking_status <> 'cancelled'
        group by 1, 2
      ) heat
    ), '[]'::jsonb),
    'patient_mix', jsonb_build_object(
      'new_patients', coalesce((
        select count(*)
        from period_patients pp
        join first_patient_booking fp on fp.patient_id = pp.patient_id
        where fp.first_on between p_start and p_end
      ), 0),
      'returning_patients', coalesce((
        select count(*)
        from period_patients pp
        join first_patient_booking fp on fp.patient_id = pp.patient_id
        where fp.first_on < p_start
      ), 0)
    )
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_practice_report(uuid, date, date, date, date, uuid, uuid, text) from public, anon;
grant execute on function public.get_practice_report(uuid, date, date, date, date, uuid, uuid, text) to authenticated;

comment on function public.get_practice_report(uuid, date, date, date, date, uuid, uuid, text) is
  'Tenant-scoped practice performance aggregates for admin and finance. SECURITY INVOKER; RLS still applies.';
