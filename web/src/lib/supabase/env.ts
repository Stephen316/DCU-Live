/// The console's Supabase project. Read here, once, instead of with `!` at each call site:
/// a missing value then names itself rather than surfacing as a confusing failure deep inside
/// @supabase/ssr. `next.config.ts` makes the same check, so a deploy without them fails to
/// build instead of failing at the first request.
///
/// Each variable is named in full, never through `process.env[name]`: Next only inlines
/// `NEXT_PUBLIC_` values it can see written out.
export function supabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must both be set.");
  }
  return { url, anonKey };
}
