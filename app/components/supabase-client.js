"use client";

import { createClient } from "@supabase/supabase-js";
import { authStorage } from "../lib/auth-storage.mjs";

let supabaseClient;

export function getSupabaseClient({ recoveryUrl } = {}) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  if (recoveryUrl !== undefined) {
    const tokens = new URLSearchParams(new URL(recoveryUrl).hash.slice(1));
    // Recovery owns this in-memory session; another tab cannot replace its user.
    const client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return client.auth.setSession({
      access_token: tokens.get("access_token"), refresh_token: tokens.get("refresh_token"),
    }).then(({ error }) => {
      if (error) throw error;
      return client;
    });
  }

  if (!supabaseClient) {
    try {
      supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { storage: authStorage },
      });
    } catch {
      return null;
    }
  }

  return supabaseClient;
}
