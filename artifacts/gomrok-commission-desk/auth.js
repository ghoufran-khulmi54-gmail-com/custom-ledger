import { supabase } from "./supabase-client.js";
import { getUserRole } from './access-domain.js';
import { rememberVerifiedUser, readOfflineUser, forgetOfflineUser, isConnectivityError } from './offline-access.js';

export async function signInWithPassword(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;

  // Verify the current user against Auth and enforce the trusted app_metadata flag.
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user || getUserRole(userData.user) === 'none') {
    await supabase.auth.signOut();
    throw new Error("This account is not authorized for the customs commission app.");
  }
  rememberVerifiedUser(userData.user);
  return data;
}

export async function requireAuthorizedUser({ allowOffline = true, redirect = true } = {}) {
  const goToLogin = (path) => { if (redirect) window.location.replace(path); };
  const fallback = () => allowOffline ? readOfflineUser() : null;
  if (globalThis.navigator?.onLine === false) {
    const cached = fallback();
    if (!cached) goToLogin('./login.html?reason=offline');
    return cached;
  }
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData?.session) {
    if (isConnectivityError(sessionError)) {
      const cached = fallback();
      if (!cached) goToLogin('./login.html?reason=offline');
      return cached;
    }
    goToLogin("./login.html");
    return null;
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user || getUserRole(data.user) === 'none') {
    if (isConnectivityError(error)) {
      const cached = fallback();
      if (!cached && allowOffline) goToLogin('./login.html?reason=offline');
      return cached;
    }
    forgetOfflineUser();
    await supabase.auth.signOut();
    goToLogin("./login.html?reason=unauthorized");
    return null;
  }

  rememberVerifiedUser(data.user);
  return data.user;
}

export async function signOutAndReturnToLogin() {
  forgetOfflineUser();
  try { await supabase.auth.signOut({ scope: 'local' }); }
  finally { window.location.replace("./login.html"); }
}
