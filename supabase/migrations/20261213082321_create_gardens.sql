BEGIN;

CREATE TABLE public.gardens (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  state jsonb NOT NULL,
  revision uuid NOT NULL,
  CONSTRAINT gardens_state_v2 CHECK ((
    jsonb_typeof(state) = 'object'
    AND state -> 'version' = '2'::jsonb
    AND jsonb_typeof(state -> 'plants') = 'array'
  ) IS TRUE)
);

ALTER TABLE public.gardens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.gardens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.gardens TO authenticated;
GRANT UPDATE (state, revision) ON TABLE public.gardens TO authenticated;

CREATE POLICY gardens_select_own ON public.gardens
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND (SELECT auth.jwt() ->> 'is_anonymous') IS DISTINCT FROM 'true'
  );

CREATE POLICY gardens_insert_own ON public.gardens
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (SELECT auth.jwt() ->> 'is_anonymous') IS DISTINCT FROM 'true'
  );

CREATE POLICY gardens_update_own ON public.gardens
  FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND (SELECT auth.jwt() ->> 'is_anonymous') IS DISTINCT FROM 'true'
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (SELECT auth.jwt() ->> 'is_anonymous') IS DISTINCT FROM 'true'
  );

COMMIT;
