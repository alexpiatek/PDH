CREATE TABLE IF NOT EXISTS public.bondi_signup_limits (
  bucket bigint NOT NULL, key_hash bytea NOT NULL, hits integer NOT NULL,
  PRIMARY KEY(bucket,key_hash)
);
REVOKE ALL ON public.bondi_signup_limits FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.bondi_allow_signup(ip text, email text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  slot bigint := floor(extract(epoch from now())/900);
  n integer;
  k text;
BEGIN
  DELETE FROM public.bondi_signup_limits WHERE bucket < slot-1;
  FOREACH k IN ARRAY ARRAY['ip:'||ip,'email:'||email] LOOP
    INSERT INTO public.bondi_signup_limits AS b VALUES(slot,sha256(convert_to(k,'UTF8')),1)
      ON CONFLICT(bucket,key_hash) DO UPDATE SET hits=b.hits+1 RETURNING hits INTO n;
    IF n > (CASE WHEN left(k,3)='ip:' THEN 15 ELSE 4 END) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.bondi_allow_signup(text,text) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='bondi_web') THEN
  GRANT EXECUTE ON FUNCTION public.bondi_allow_signup(text,text) TO bondi_web;
 END IF;
END $$;
