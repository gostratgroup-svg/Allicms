-- AlliDesk Finance follow-up: restore unpaid invoice status after a full payment
-- reversal, and allow voiding invoices left in partially_paid with no active payments.
-- File only. Do not apply this migration to a live Supabase project until G approves.
--
-- Existing invoice status values, workflow event types, and tenant admin/finance
-- checks are preserved. No constraint values are dropped.

-- ---------------------------------------------------------------------------
-- 1. Recalculate unpaid issued invoices back to awaiting_payment (or overdue).
-- reverse_payment already calls this function after allocations are reversed.
-- ---------------------------------------------------------------------------

create or replace function public.recalculate_invoice_payment_balance(target_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  invoice_record public.invoices%rowtype;
  paid_amount numeric(12, 2);
  new_status text;
  new_payment_status text;
  new_collection_status text;
begin
  select * into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  select coalesce(sum(allocated_amount), 0)::numeric(12, 2)
  into paid_amount
  from public.payment_allocations
  where invoice_id = target_invoice_id
    and tenant_id = invoice_record.tenant_id
    and allocation_status = 'active'
    and deleted_at is null;

  if paid_amount <= 0 then
    new_payment_status := 'unpaid';
  elsif paid_amount < invoice_record.total_amount then
    new_payment_status := 'partially_paid';
  elsif paid_amount = invoice_record.total_amount then
    new_payment_status := 'paid';
  else
    new_payment_status := 'overpaid';
  end if;

  if invoice_record.invoice_status in ('voided', 'cancelled', 'written_off') then
    new_status := invoice_record.invoice_status;
  elsif new_payment_status in ('paid', 'overpaid') then
    new_status := 'paid';
  elsif new_payment_status = 'partially_paid' then
    new_status := 'partially_paid';
  elsif invoice_record.due_date is not null and invoice_record.due_date < current_date and invoice_record.total_amount - paid_amount > 0 then
    new_status := 'overdue';
  elsif invoice_record.invoice_status in ('issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue') then
    new_status := 'awaiting_payment';
  else
    new_status := invoice_record.invoice_status;
  end if;

  new_collection_status := case
    when new_status = 'overdue' then 'overdue'
    when new_status = 'written_off' then 'written_off'
    when new_status = 'disputed' then 'disputed'
    else 'normal'
  end;

  update public.invoices
  set
    amount_paid = paid_amount,
    balance_due = greatest(0, round((total_amount - paid_amount)::numeric, 2)),
    payment_status = new_payment_status,
    invoice_status = new_status,
    collection_status = new_collection_status,
    overdue_since = case when new_status = 'overdue' then coalesce(overdue_since, due_date) else null end,
    last_payment_at = case when paid_amount > 0 then now() else last_payment_at end
  where id = target_invoice_id;
end;
$$;

revoke all on function public.recalculate_invoice_payment_balance(uuid) from public, anon, authenticated;

comment on function public.recalculate_invoice_payment_balance(uuid) is
  'Recalculates invoice payment totals. When no active allocations remain, an issued unpaid invoice returns to awaiting_payment or overdue.';

-- ---------------------------------------------------------------------------
-- 2. reverse_payment: after balances are recalculated, restore unpaid invoices
-- that would otherwise remain partially_paid or paid with amount_paid = 0.
-- ---------------------------------------------------------------------------

create or replace function public.reverse_payment(target_payment_id uuid, reversal_reason_input text)
returns table (
  payment_id uuid,
  reversed_payment boolean,
  payment_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_record public.payments%rowtype;
  previous_payment_status text;
  allocation_record public.payment_allocations%rowtype;
  affected_invoice_ids uuid[] := '{}'::uuid[];
  affected_invoice_id uuid;
  invoice_record public.invoices%rowtype;
  previous_invoice_status text;
  restored_invoice_status text;
  restored_event_type text;
  active_allocation_count integer;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to reverse this payment';
  end if;

  select p.* into payment_record
  from public.payments p
  where p.id = target_payment_id
    and p.deleted_at is null
  for update;

  if payment_record.id is null then
    raise exception 'Payment not found';
  end if;

  if not public.has_tenant_role(payment_record.tenant_id, array['admin', 'finance']) then
    raise exception 'Not allowed to reverse this payment';
  end if;

  if reversal_reason_input is null or btrim(reversal_reason_input) = '' then
    raise exception 'Payment reversal reason is required';
  end if;

  if payment_record.payment_status = 'reversed' then
    payment_id := payment_record.id;
    reversed_payment := false;
    payment_status := payment_record.payment_status;
    return next;
    return;
  end if;

  previous_payment_status := payment_record.payment_status;

  for allocation_record in
    select pa.*
    from public.payment_allocations pa
    where pa.payment_id = payment_record.id
      and pa.tenant_id = payment_record.tenant_id
      and pa.allocation_status = 'active'
      and pa.deleted_at is null
    for update
  loop
    update public.payment_allocations pa
    set
      allocation_status = 'reversed',
      reversed_at = now(),
      reversed_by_profile_id = auth.uid(),
      reversal_reason = reversal_reason_input,
      updated_by_profile_id = auth.uid()
    where pa.id = allocation_record.id;

    affected_invoice_ids := array_append(affected_invoice_ids, allocation_record.invoice_id);

    insert into public.payment_workflow_events (
      tenant_id, payment_id, payment_allocation_id, invoice_id, financial_account_id, patient_id,
      responsible_party_id, event_type, idempotency_key, payload, created_by_profile_id
    )
    values (
      payment_record.tenant_id, payment_record.id, allocation_record.id, allocation_record.invoice_id,
      payment_record.financial_account_id, allocation_record.patient_id, allocation_record.responsible_party_id,
      'allocation_reversed',
      'payment:' || payment_record.id::text || ':allocation:' || allocation_record.id::text || ':allocation_reversed:v1',
      jsonb_build_object('reason', reversal_reason_input), auth.uid()
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;
  end loop;

  update public.account_credits ac
  set
    credit_status = 'reversed',
    remaining_amount = 0,
    updated_by_profile_id = auth.uid()
  where ac.tenant_id = payment_record.tenant_id
    and ac.source_payment_id = payment_record.id
    and ac.deleted_at is null
    and ac.credit_status in ('available', 'partially_used');

  update public.payments p
  set
    payment_status = 'reversed',
    reconciliation_status = 'reversed',
    allocated_amount = 0,
    unallocated_amount = 0,
    reversed_at = now(),
    reversed_by_profile_id = auth.uid(),
    reversal_reason = reversal_reason_input,
    updated_by_profile_id = auth.uid()
  where p.id = payment_record.id
  returning p.* into payment_record;

  if array_length(affected_invoice_ids, 1) is not null then
    for affected_invoice_id in
      select distinct unnest(affected_invoice_ids)
    loop
      select i.invoice_status
      into previous_invoice_status
      from public.invoices i
      where i.id = affected_invoice_id
        and i.tenant_id = payment_record.tenant_id
        and i.deleted_at is null
      for update;

      perform public.recalculate_invoice_payment_balance(affected_invoice_id);

      select i.*
      into invoice_record
      from public.invoices i
      where i.id = affected_invoice_id
        and i.tenant_id = payment_record.tenant_id
        and i.deleted_at is null
      for update;

      if invoice_record.id is null then
        raise exception 'Invoice not found';
      end if;

      select count(*)
      into active_allocation_count
      from public.payment_allocations pa
      join public.payments p
        on p.id = pa.payment_id
       and p.tenant_id = pa.tenant_id
      where pa.invoice_id = invoice_record.id
        and pa.tenant_id = invoice_record.tenant_id
        and pa.deleted_at is null
        and pa.allocation_status = 'active'
        and p.deleted_at is null
        and p.payment_status <> 'reversed';

      if invoice_record.amount_paid = 0
        and invoice_record.balance_due = invoice_record.total_amount
        and active_allocation_count = 0
        and invoice_record.invoice_status in ('partially_paid', 'paid')
      then
        restored_invoice_status := case
          when invoice_record.due_date is not null
            and invoice_record.due_date < current_date
            and invoice_record.balance_due > 0
          then 'overdue'
          else 'awaiting_payment'
        end;

        update public.invoices i
        set
          invoice_status = restored_invoice_status,
          payment_status = 'unpaid',
          collection_status = case when restored_invoice_status = 'overdue' then 'overdue' else 'normal' end,
          overdue_since = case
            when restored_invoice_status = 'overdue' then coalesce(i.overdue_since, i.due_date)
            else null
          end,
          updated_by_profile_id = auth.uid()
        where i.id = invoice_record.id
        returning i.* into invoice_record;
      end if;

      if invoice_record.amount_paid = 0
        and invoice_record.balance_due = invoice_record.total_amount
        and active_allocation_count = 0
        and previous_invoice_status is distinct from invoice_record.invoice_status
        and invoice_record.invoice_status in ('awaiting_payment', 'overdue')
      then
        restored_event_type := case
          when invoice_record.invoice_status = 'overdue' then 'invoice_overdue'
          else 'invoice_awaiting_payment'
        end;

        insert into public.invoice_status_history (
          tenant_id, invoice_id, session_id, booking_id, patient_id,
          from_status, to_status, event_type, event_reason, is_patient_visible, created_by_profile_id
        )
        values (
          invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
          previous_invoice_status, invoice_record.invoice_status, restored_event_type,
          'All active payments reversed; invoice returned to unpaid issued status',
          true, auth.uid()
        );

        insert into public.invoice_workflow_events (
          tenant_id, invoice_id, session_id, booking_id, patient_id,
          event_type, idempotency_key, payload, created_by_profile_id
        )
        values (
          invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
          restored_event_type,
          'invoice:' || invoice_record.id::text || ':payment:' || payment_record.id::text || ':' || restored_event_type || ':v1',
          jsonb_build_object('reason', reversal_reason_input, 'payment_id', payment_record.id),
          auth.uid()
        )
        on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;
      end if;
    end loop;
  end if;

  update public.receipts r
  set
    receipt_status = 'reversed',
    reversed_at = now(),
    reversed_by_profile_id = auth.uid(),
    reversal_reason = reversal_reason_input,
    updated_by_profile_id = auth.uid()
  where r.payment_id = payment_record.id
    and r.tenant_id = payment_record.tenant_id
    and r.deleted_at is null
    and r.receipt_status = 'issued';

  insert into public.payment_status_history (
    tenant_id, payment_id, financial_account_id, patient_id, responsible_party_id,
    from_status, to_status, event_type, event_reason, created_by_profile_id
  )
  values (
    payment_record.tenant_id, payment_record.id, payment_record.financial_account_id, payment_record.patient_id,
    payment_record.responsible_party_id, previous_payment_status, 'reversed', 'payment_reversed', reversal_reason_input, auth.uid()
  );

  insert into public.payment_workflow_events (
    tenant_id, payment_id, financial_account_id, patient_id, responsible_party_id,
    event_type, idempotency_key, payload, created_by_profile_id
  )
  values (
    payment_record.tenant_id, payment_record.id, payment_record.financial_account_id, payment_record.patient_id,
    payment_record.responsible_party_id, 'payment_reversed',
    'payment:' || payment_record.id::text || ':payment_reversed:v1',
    jsonb_build_object('reason', reversal_reason_input), auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  if payment_record.patient_id is not null then
    insert into public.patient_history_events (
      tenant_id, patient_id, event_type, event_title, event_body, source_table, source_id,
      is_patient_visible, occurred_at, created_by_profile_id, metadata
    )
    values (
      payment_record.tenant_id, payment_record.patient_id, 'payment_reversed', 'Payment reversed',
      'A payment was reversed on the account.', 'payments', payment_record.id,
      false, now(), auth.uid(), jsonb_build_object('payment_id', payment_record.id)
    );
  end if;

  payment_id := payment_record.id;
  reversed_payment := true;
  payment_status := payment_record.payment_status;
  return next;
end;
$$;

revoke all on function public.reverse_payment(uuid, text) from public, anon;
grant execute on function public.reverse_payment(uuid, text) to authenticated;

comment on function public.reverse_payment(uuid, text) is
  'Reverses a payment and its active allocations and credits through the approved tenant-authorised finance lifecycle. When no active payments remain, the invoice returns to awaiting_payment or overdue.';

-- ---------------------------------------------------------------------------
-- 3. void_invoice: allow partially_paid only when amount_paid is 0 and no
-- active unreversed payment allocations remain.
-- ---------------------------------------------------------------------------

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text default null)
returns table (
  invoice_id uuid,
  invoice_status text,
  voided_invoice boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  invoice_record public.invoices%rowtype;
  resolved_reason text;
  active_allocation_count integer;
  previous_status text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to void this invoice';
  end if;

  select i.*
  into invoice_record
  from public.invoices i
  where i.id = p_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance']) then
    raise exception 'Not allowed to void this invoice';
  end if;

  if invoice_record.invoice_status = 'voided' then
    invoice_id := invoice_record.id;
    invoice_status := invoice_record.invoice_status;
    voided_invoice := false;
    return next;
    return;
  end if;

  if invoice_record.invoice_status in ('cancelled', 'written_off', 'paid') then
    raise exception 'This invoice cannot be voided in its current status';
  end if;

  if invoice_record.invoice_status = 'partially_paid' then
    if invoice_record.amount_paid > 0 then
      raise exception 'Reverse payments before voiding this invoice';
    end if;
  elsif invoice_record.invoice_status not in (
    'draft', 'review_required', 'ready_to_confirm', 'confirmed', 'issued', 'awaiting_payment', 'overdue'
  ) then
    raise exception 'This invoice cannot be voided in its current status';
  end if;

  select count(*)
  into active_allocation_count
  from public.payment_allocations pa
  join public.payments p
    on p.id = pa.payment_id
   and p.tenant_id = pa.tenant_id
  where pa.invoice_id = invoice_record.id
    and pa.tenant_id = invoice_record.tenant_id
    and pa.deleted_at is null
    and pa.allocation_status = 'active'
    and p.deleted_at is null
    and p.payment_status <> 'reversed';

  if invoice_record.amount_paid > 0 or active_allocation_count > 0 then
    raise exception 'Reverse payments before voiding this invoice';
  end if;

  resolved_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if resolved_reason is null then
    resolved_reason := 'Invoice voided';
  end if;

  previous_status := invoice_record.invoice_status;

  update public.invoices i
  set
    invoice_status = 'voided',
    voided_at = now(),
    voided_by_profile_id = auth.uid(),
    void_reason = resolved_reason,
    patient_link_visible = false,
    patient_link_update_ready = true,
    updated_by_profile_id = auth.uid()
  where i.id = invoice_record.id;

  insert into public.invoice_status_history (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    from_status, to_status, event_type, event_reason, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    previous_status, 'voided', 'invoice_voided', resolved_reason, auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    event_type, idempotency_key, payload, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    'invoice_voided',
    'invoice:' || invoice_record.id::text || ':invoice_voided:v1',
    jsonb_build_object('reason', resolved_reason),
    auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id, patient_id, event_type, event_title, event_body,
    source_table, source_id, is_patient_visible, occurred_at, created_by_profile_id, metadata
  )
  values (
    invoice_record.tenant_id,
    invoice_record.patient_id,
    'invoice_voided',
    'Invoice voided',
    'An invoice was voided by the practice.',
    'invoices',
    invoice_record.id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object('reason', resolved_reason)
  );

  invoice_id := invoice_record.id;
  invoice_status := 'voided';
  voided_invoice := true;
  return next;
end;
$$;

revoke all on function public.void_invoice(uuid, text) from public, anon;
grant execute on function public.void_invoice(uuid, text) to authenticated;

comment on function public.void_invoice(uuid, text) is
  'Voids an unpaid invoice for tenant admin or finance users. Active unreversed payments must be reversed first. A partially_paid invoice may be voided only when amount_paid is 0 and no active allocations remain.';

-- ---------------------------------------------------------------------------
-- 4. Allow reverse_payment to restore invoice lifecycle status after reversal.
-- ---------------------------------------------------------------------------

create or replace function public.prevent_direct_invoice_lifecycle_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  call_stack text := '';
  lifecycle_change boolean;
  approved_rpc_call boolean;
  approved_total_recalculation boolean;
begin
  get diagnostics call_stack = pg_context;

  lifecycle_change :=
    old.invoice_status is distinct from new.invoice_status
    or old.payment_status is distinct from new.payment_status
    or old.confirmed_at is distinct from new.confirmed_at
    or old.issued_at is distinct from new.issued_at
    or old.last_payment_at is distinct from new.last_payment_at
    or old.cancelled_at is distinct from new.cancelled_at
    or old.voided_at is distinct from new.voided_at
    or old.amount_paid is distinct from new.amount_paid
    or old.balance_due is distinct from new.balance_due;

  approved_rpc_call :=
    call_stack like '%PL/pgSQL function confirm_invoice(%'
    or call_stack like '%PL/pgSQL function issue_invoice(%'
    or call_stack like '%PL/pgSQL function recalculate_invoice_payment_balance(%'
    or call_stack like '%PL/pgSQL function apply_session_terminal_outcome(%'
    or call_stack like '%PL/pgSQL function resolve_invoice_review(%'
    or call_stack like '%PL/pgSQL function void_invoice(%'
    or call_stack like '%PL/pgSQL function reverse_payment(%';

  approved_total_recalculation :=
    old.invoice_status in ('draft', 'review_required', 'ready_to_confirm')
    and new.invoice_status = old.invoice_status
    and new.payment_status is not distinct from old.payment_status
    and new.confirmed_at is not distinct from old.confirmed_at
    and new.issued_at is not distinct from old.issued_at
    and new.last_payment_at is not distinct from old.last_payment_at
    and new.cancelled_at is not distinct from old.cancelled_at
    and new.voided_at is not distinct from old.voided_at
    and new.amount_paid is not distinct from old.amount_paid
    and new.balance_due = greatest(0, round((new.total_amount - new.amount_paid)::numeric, 2))
    and exists (
      select 1
      from public.invoice_internal_recalculation_context c
      where c.transaction_id = txid_current()
        and c.backend_pid = pg_backend_pid()
        and c.tenant_id = new.tenant_id
        and c.invoice_id = new.id
        and c.operation = 'recalculate_invoice_totals'
    );

  if lifecycle_change
    and auth.uid() is not null
    and not approved_rpc_call
    and not approved_total_recalculation
  then
    raise exception 'Invoice lifecycle changes must use approved RPCs';
  end if;

  return new;
end;
$$;

revoke all on function public.prevent_direct_invoice_lifecycle_update() from public, anon, authenticated;

comment on function public.prevent_direct_invoice_lifecycle_update() is
  'Blocks direct authenticated invoice lifecycle mutations. Approved lifecycle RPCs, including payment reversal, review resolution and voiding, remain allowed.';
