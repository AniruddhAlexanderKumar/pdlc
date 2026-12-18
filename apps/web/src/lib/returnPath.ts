/** Keep return destinations on this application, including after URL normalisation. */
export function safeReturnPath(value: string | null): string | null {
  if (!value?.startsWith('/')) return null;
  const base = 'https://solution-velocity.invalid';
  try {
    const destination = new URL(value, base);
    if (destination.origin !== base || destination.pathname.startsWith('//')) return null;
    return destination.pathname + destination.search + destination.hash;
  } catch {
    return null;
  }
}

/** Restrict admin sign-in to protected routes. Never redirect back to login. */
export function adminDestination(value: string | null): string | null {
  const path = safeReturnPath(value);
  if (!path) return null;
  return ['/admin', '/admin/help', '/admin/assistant', '/intelligence'].includes(
    path.split(/[?#]/)[0]!.replace(/\/+$/, '')
  ) ? path : null;
}
