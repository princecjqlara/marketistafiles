const bucket = 'marketista-files'
const path = '/storage/v1/object'
export function storageRequest(route, options = {}) {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) throw Error('Missing storage configuration')
  return fetch(SUPABASE_URL + route, {
    ...options, redirect:'error', signal:AbortSignal.timeout(30000),
    headers:{...options.headers,apikey:SUPABASE_SECRET_KEY}
  })
}

export async function readPrivate(key) {
  const response = await storageRequest(path + '/authenticated/' + bucket + '/v1/' + key)
  if (!response.ok) throw Error('Private media unavailable (' + response.status + ')')
  return Buffer.from(await response.arrayBuffer())
}

export async function uploadPrivate(key, body) {
  const response = await storageRequest(path + '/' + bucket + '/v1/' + key, {
    method:'POST', headers:{'content-type':'application/octet-stream','x-upsert':'true'}, body
  })
  if (!response.ok) throw Error('Media upload failed (' + response.status + ')')
  await response.text()
}
