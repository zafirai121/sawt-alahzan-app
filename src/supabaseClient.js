import { createClient } from '@supabase/supabase-js';

// Read before the client starts: it signs in from the link's tokens and then
// clears them from the address bar
export const isPasswordRecovery = /[#&]type=recovery\b/.test(location.hash);

// A link that did not work (an old or used reset link: error_code=otp_expired),
// in the address's # or ?: kept for the app to say (see sayLinkError in main.js),
// and taken out of the address before the client starts, so neither it nor a reload reads it again
const LINK_ERROR_KEYS = ['error', 'error_code', 'error_description'];
function takeLinkError() {
  const url = new URL(location.href);
  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.slice(1));
  const inHash = LINK_ERROR_KEYS.some((k) => hash.has(k));
  const from = inHash ? hash : LINK_ERROR_KEYS.some((k) => query.has(k)) ? query : null;
  if (!from) return null;
  const found = { code: from.get('error_code') || from.get('error') || '', description: from.get('error_description') || '' };
  LINK_ERROR_KEYS.forEach((k) => { query.delete(k); hash.delete(k); });
  const rest = inHash ? (hash.toString() ? `#${hash}` : '') : url.hash;
  history.replaceState(history.state, '', url.pathname + url.search + rest);
  return found;
}
export const authLinkError = takeLinkError();

const supabaseUrl = 'https://ckhtndmrcypkqrpjlzli.supabase.co';
const supabaseKey = 'sb_publishable_8jeopxp1S7VUh8hj0B6syA_4rSIaJuN';

export const supabase = createClient(supabaseUrl, supabaseKey);
