-- Keep invoice and statement logos in the fixed top-left position.
-- File only. Do not apply this migration to a live Supabase project until approved.

alter table public.practice_branding
  alter column invoice_logo_position set default 'top_left',
  alter column statement_logo_position set default 'top_left';
