export const PRODUCTION_SUPABASE_REF = 'gyzjiwuaczfjrkztwjzm'

export function sandboxDatabase(env: NodeJS.ProcessEnv) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  if (env.STRIPE_MODE !== 'sandbox' || env.VERCEL_ENV === 'production' ||
      env.NEXT_PUBLIC_GA4_STREAM_VERIFIED === 'true') return null

  if (/^http:\/\/(?:localhost|127\.0\.0\.1):[0-9]+$/.test(url)) {
    return env.PRINTINGBG_SANDBOX_SUPABASE_REF ? null : { url, ref: null }
  }

  const ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
  if (!ref || !/^[a-z]{20}$/.test(ref) || ref === PRODUCTION_SUPABASE_REF ||
      url !== 'https://' + ref + '.supabase.co') return null
  return { url, ref }
}

export function validHostedKeys(ref: string, anon: string | undefined, service: string | undefined) {
  if (!anon || !service || anon === service) return false
  function matches(key: string, role: string, prefix: string) {
    if (new RegExp('^' + prefix + '[A-Za-z0-9_-]+$').test(key)) return true
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'))
      return payload.role === role && payload.ref === ref
    } catch { return false }
  }
  return matches(anon, 'anon', 'sb_publishable_') && matches(service, 'service_role', 'sb_secret_')
}

// Called before Next.js serves or prerenders anything against the hosted project.
export async function verifyHostedSandbox(env: NodeJS.ProcessEnv, request = fetch) {
  const target = sandboxDatabase(env)
  if (!target) return false
  if (!target.ref) return true
  const { ref, url } = target
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const service = env.SUPABASE_SERVICE_ROLE_KEY
  const platform = env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT ?? ''
  if (!anon || !service || !validHostedKeys(ref, anon, service) || !/^acct_[a-zA-Z0-9]+$/.test(platform)) return false
  const opts = { redirect: 'error' as const, cache: 'no-store' as const, signal: AbortSignal.timeout(8000) }
  const headers = { apikey: service, ...(service.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + service }) }
  try {
    const marker = await request(url + '/rest/v1/billing_sandbox?select=platform,supabase_project_ref', { ...opts, headers })
    if (!marker.ok) return false
    const rows = await marker.json()
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].platform !== platform ||
        rows[0].supabase_project_ref !== ref) return false
    const auth = await request(url + '/auth/v1/settings', { ...opts, headers: { apikey: anon } })
    await auth.body?.cancel()
    return auth.ok
  } catch { return false }
}
