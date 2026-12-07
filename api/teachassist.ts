// POST /api/teachassist  { username, password }  ->  Report
// Runs on the server (Vite dev server locally, a serverless function when deployed).
import { getReport, TeachAssistError } from '../server/teachassist.ts'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

export async function POST(request: Request): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json({ error: 'Invalid request.' }, 400)
  }

  const { username, password } = (body ?? {}) as Record<string, unknown>
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return json({ error: 'Enter your student number and password.' }, 400)
  }
  if (username.length > 32 || password.length > 128) {
    return json({ error: 'Invalid request.' }, 400)
  }

  try {
    return json(await getReport(username.trim(), password))
  } catch (err) {
    if (err instanceof TeachAssistError) return json({ error: err.message }, err.status)
    // Never log the request body: it contains the password.
    console.error('TeachAssist request failed:', err instanceof Error ? err.message : 'unknown error')
    return json({ error: 'Something went wrong talking to TeachAssist. Try again in a minute.' }, 502)
  }
}
