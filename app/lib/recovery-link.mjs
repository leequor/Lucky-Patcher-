export function isRecoveryLink(href) {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.slice(1));
  return ![url.searchParams, hash].some((params) => params.has("error") || params.has("error_code")) &&
    hash.get("type") === "recovery" && Boolean(hash.get("access_token")) && Boolean(hash.get("refresh_token"));
}

export async function verifyRecoverySession(href, auth) {
  if (!isRecoveryLink(href)) return false;
  const accessToken = new URLSearchParams(new URL(href).hash.slice(1)).get("access_token");
  const { data, error } = await auth.getSession();
  if (error || !data.session || data.session.access_token !== accessToken) return false;
  const { data: verified, error: verificationError } = await auth.getUser(accessToken);
  return !verificationError && Boolean(verified.user?.id) && verified.user.id === data.session.user?.id;
}
