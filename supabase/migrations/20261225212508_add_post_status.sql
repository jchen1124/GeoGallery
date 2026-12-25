ALTER TABLE public.posts
ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'
CHECK (status IN ('pending', 'approved', 'deleting'));

ALTER TABLE public.posts
ALTER COLUMN status SET DEFAULT 'pending';