import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabasePublishableKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const USERNAME_RE = /^[a-z0-9_-]{3,20}$/;

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function validateUsername(raw: string): string | null {
  const username = normalizeUsername(raw);
  if (!username) {
    return '아이디를 입력해 주세요.';
  }
  if (!USERNAME_RE.test(username)) {
    return '아이디는 영문 소문자, 숫자, 밑줄(_), 하이픈(-)만 사용해 3~20자로 입력해 주세요.';
  }
  return null;
}

/**
 * Converts a username ID into a synthetic email address using a valid .app TLD
 * so Supabase GoTrue accepts ID/PW login without exposing real user emails.
 */
export function usernameToAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@id.jlpt-pwa.app`;
}

export function extractUsernameFromEmail(email?: string | null): string {
  if (!email) return 'learner';
  const localPart = email.split('@')[0] ?? 'learner';
  const cleaned = localPart.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (cleaned.length >= 3 && cleaned.length <= 20) return cleaned;
  return cleaned.padEnd(3, '0').slice(0, 20);
}
