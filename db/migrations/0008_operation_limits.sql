-- Independent of the signup/MFA buckets. One atomic schedule per operation and subject.
CREATE TABLE IF NOT EXISTS public.bondi_operation_limits (
  operation text NOT NULL,
  subject_hash bytea NOT NULL,
  next_at timestamptz NOT NULL,
  PRIMARY KEY (operation, subject_hash)
);
CREATE INDEX IF NOT EXISTS bondi_limits_expiry ON public.bondi_operation_limits(next_at);
REVOKE ALL ON public.bondi_operation_limits FROM PUBLIC;

-- Virtual scheduling: allow a bounded burst, then replenish one unit per spacing.
-- Return zero for admission or the minimum whole seconds before another attempt.
CREATE OR REPLACE FUNCTION public.bondi_operation_wait(op text, subject text, refund boolean)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
  capacity integer;
  spacing interval;
  stamp timestamptz := clock_timestamp();
  key_hash bytea;
  scheduled timestamptz;
BEGIN
  IF subject IS NULL OR btrim(subject) = '' OR refund IS NULL THEN
    RAISE EXCEPTION 'Missing operation input';
  END IF;
  CASE op
    WHEN 'login' THEN capacity := 10; spacing := interval '90 seconds';
    WHEN 'register' THEN capacity := 5; spacing := interval '180 seconds';
    WHEN 'quick' THEN capacity := 10; spacing := interval '3 seconds';
    WHEN 'join' THEN capacity := 12; spacing := interval '2 seconds';
    WHEN 'code' THEN capacity := 8; spacing := interval '15 seconds';
    WHEN 'create' THEN capacity := 5; spacing := interval '30 seconds';
    ELSE RAISE EXCEPTION 'Unknown operation';
  END CASE;
  key_hash := sha256(convert_to(subject,'UTF8'));
  IF refund THEN
    IF op NOT IN ('login','code') THEN RAISE EXCEPTION 'Operation cannot be refunded'; END IF;
    UPDATE public.bondi_operation_limits SET next_at=greatest(stamp,next_at-spacing)
      WHERE operation=op AND subject_hash=key_hash AND next_at>stamp;
    RETURN 0;
  END IF;
  INSERT INTO public.bondi_operation_limits AS b VALUES(op,key_hash,stamp+spacing)
    ON CONFLICT (operation,subject_hash) DO UPDATE
    SET next_at=greatest(stamp,b.next_at)+spacing
    WHERE b.next_at<=stamp+(capacity-1)*spacing
    RETURNING next_at INTO scheduled;
  IF NOT FOUND THEN
    SELECT next_at INTO scheduled FROM public.bondi_operation_limits
      WHERE operation=op AND subject_hash=key_hash;
    RETURN greatest(1,ceil(extract(epoch FROM scheduled-stamp-(capacity-1)*spacing))::integer);
  END IF;
  -- Bounded cleanup, never delete a bucket that still has outstanding debt.
  IF random()<0.02 THEN
    DELETE FROM public.bondi_operation_limits WHERE ctid IN (
      SELECT ctid FROM public.bondi_operation_limits WHERE next_at<stamp-interval '1 day'
      ORDER BY next_at LIMIT 100 FOR UPDATE SKIP LOCKED
    );
  END IF;
  RETURN 0;
END $$;
REVOKE ALL ON FUNCTION public.bondi_operation_wait(text,text,boolean) FROM PUBLIC;
