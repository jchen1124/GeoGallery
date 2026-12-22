import { supabase } from "./supabase";

// Keep credentials on our API. Supabase refreshes an expired session if possible.
export async function authenticatedFetch(path: `/api/${string}`, init: RequestInit = {}) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) {
    throw new Error("Please sign in again.");
  }

  const headers = new Headers(init.headers); 
  headers.set("Authorization", `Bearer ${session.access_token}`); // Add the access token to the request headers
  return fetch(`${import.meta.env.VITE_API_URL}${path}`, { ...init, headers });
}
