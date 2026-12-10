"use client";

import { createClient } from "@supabase/supabase-js";
import { authStorage } from "../lib/auth-storage.mjs";

let supabaseClient;

export function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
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
