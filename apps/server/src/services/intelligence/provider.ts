/** Only a fixed provider label may cross the admin API boundary. */
export function providerHint(connection: string) {
  try {
    const host = new URL(connection).hostname.toLowerCase().replace(/\.$/, '');
    if (host.endsWith('.neon.tech')) return 'Neon';
    if (host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com')) return 'Supabase';
    if (host.endsWith('.render.com') || /^dpg-[a-z0-9]+-[a-z]$/.test(host)) return 'Render';
  } catch {
    // Connection strings may use non-URL formats. Never log parser errors.
  }
  return 'Unknown';
}
