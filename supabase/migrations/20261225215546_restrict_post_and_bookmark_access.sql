-- Ensure RLS remains enabled
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookmarks ENABLE ROW LEVEL SECURITY;

-- Remove existing client-facing post policies
DROP POLICY IF EXISTS "Anyone can insert posts temporarily"
ON public.posts;

DROP POLICY IF EXISTS "Public posts are viewable by everyone"
ON public.posts;

DROP POLICY IF EXISTS "Users can insert their own posts"
ON public.posts;

DROP POLICY IF EXISTS "Users can update their own posts"
ON public.posts;

DROP POLICY IF EXISTS "Users can delete their own posts"
ON public.posts;

-- Remove existing client-facing bookmark policies
DROP POLICY IF EXISTS "Users can create their own bookmarks"
ON public.bookmarks;

DROP POLICY IF EXISTS "Users can delete their own bookmarks"
ON public.bookmarks;

DROP POLICY IF EXISTS "Users can view their own bookmarks"
ON public.bookmarks;

-- Remove direct client permissions
REVOKE ALL PRIVILEGES ON TABLE public.posts
FROM anon, authenticated, PUBLIC;

REVOKE ALL PRIVILEGES ON TABLE public.bookmarks
FROM anon, authenticated, PUBLIC;

REVOKE ALL PRIVILEGES ON SEQUENCE public.posts_id_seq
FROM anon, authenticated, PUBLIC;