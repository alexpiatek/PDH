-- Preserve existing consent without claiming that older addresses were verified.
DO $$ BEGIN
 ALTER TABLE public.early_access_signups ADD COLUMN IF NOT EXISTS pre_confirmation_signup boolean NOT NULL DEFAULT true;
 ALTER TABLE public.early_access_signups ALTER COLUMN pre_confirmation_signup SET DEFAULT false;
END $$;
ALTER TABLE public.early_access_signups ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
CREATE TABLE IF NOT EXISTS public.bondi_pending(email text PRIMARY KEY, token_hash text UNIQUE NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS public.bondi_admin_sessions(uid text PRIMARY KEY, step bigint NOT NULL, digest text NOT NULL, expires timestamptz NOT NULL);
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='bondi_web') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.bondi_pending,public.bondi_admin_sessions TO bondi_web;
 GRANT SELECT(pre_confirmation_signup,confirmed_at) ON public.early_access_signups TO bondi_web;
 GRANT UPDATE(confirmed_at) ON public.early_access_signups TO bondi_web;
 END IF;
END $$;
