// Browser-only Supabase client. The publishable key is safe to expose in frontend code.
// Never put a service_role or secret key in this file.
import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  "https://ltmqpvkhmwsjlblzwciw.supabase.co",
  "sb_publishable_V0Ub-TV9knUxEUn0-Re2FA_sxTRaHfM",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
