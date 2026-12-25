CREATE SEQUENCE "public"."posts_id_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE "public"."bookmarks" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "post_id"    bigint                   NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "bookmarks_pkey" PRIMARY KEY (id),
  CONSTRAINT "bookmarks_user_id_post_id_key" UNIQUE (user_id, post_id)
);

ALTER TABLE "public"."bookmarks"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."posts" (
  "id"          bigint                   NOT NULL DEFAULT nextval('public.posts_id_seq'::regclass),
  "user_id"     uuid,
  "image_url"   text                     NOT NULL,
  "description" text,
  "latitude"    double precision         NOT NULL,
  "longitude"   double precision         NOT NULL,
  "created_at"  timestamp with time zone DEFAULT now(),
  "photo_date"  timestamp with time zone,
  CONSTRAINT "posts_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."posts"
  ENABLE ROW LEVEL SECURITY;

ALTER SEQUENCE "public"."posts_id_seq" OWNED BY "public"."posts"."id";

ALTER TABLE "public"."bookmarks"
  ADD CONSTRAINT "bookmarks_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."bookmarks"
  ADD CONSTRAINT "bookmarks_post_id_fkey" FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;

ALTER TABLE "public"."posts"
  ADD CONSTRAINT "posts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX idx_posts_created_at ON public.posts USING btree (created_at DESC);

CREATE INDEX idx_posts_user_id ON public.posts USING btree (user_id);

CREATE POLICY "Users can create their own bookmarks" ON "public"."bookmarks"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can delete their own bookmarks" ON "public"."bookmarks"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view their own bookmarks" ON "public"."bookmarks"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Allow service role deletes" ON "public"."posts"
  FOR DELETE
  TO "service_role"
  USING (true);

CREATE POLICY "Anyone can insert posts temporarily" ON "public"."posts"
  FOR INSERT
  TO "anon"
  WITH CHECK (true);

CREATE POLICY "Public posts are viewable by everyone" ON "public"."posts"
  FOR SELECT
  TO PUBLIC
  USING (true);

CREATE POLICY "Users can delete their own posts" ON "public"."posts"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert their own posts" ON "public"."posts"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update their own posts" ON "public"."posts"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Authenticated users can upload images" ON "storage"."objects"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((bucket_id = 'post-images'::text));

CREATE POLICY "Public Read" ON "storage"."objects"
  FOR SELECT
  TO PUBLIC
  USING ((bucket_id = 'post-images'::text));

CREATE POLICY "Users can delete their own images" ON "storage"."objects"
  FOR DELETE
  TO "authenticated"
  USING (((bucket_id = 'post-images'::text) AND (OWNER = auth.uid())));

CREATE POLICY "Users can update their own images" ON "storage"."objects"
  FOR UPDATE
  TO "authenticated"
  USING (((bucket_id = 'post-images'::text) AND (OWNER = auth.uid())))
  WITH CHECK ((bucket_id = 'post-images'::text));

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."posts_id_seq" TO "anon", "authenticated";

REVOKE ALL ON SEQUENCE "public"."posts_id_seq" FROM "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."posts_id_seq" TO "postgres";

GRANT SELECT, UPDATE, USAGE ON SEQUENCE "public"."posts_id_seq" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bookmarks" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."bookmarks" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bookmarks" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."bookmarks" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."posts" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."posts" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."posts" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."posts" TO "service_role";

