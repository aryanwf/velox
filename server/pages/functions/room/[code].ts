/**
 * The website's one Function: it passes /room/<code> on to the rooms, so that players see only this address. It stores
 * and logs nothing. It imports nothing, so that this folder can be deployed as it is.
 */
const SITE = 'veloxrace.pages.dev';
const LOCAL = ['127.0.0.1', 'localhost'];
const ORIGIN = /^(https:\/\/veloxrace\.pages\.dev|http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?)$/;

interface Context {
  readonly request: Request;
  readonly env: { readonly ROOMS?: { fetch(request: Request): Promise<Response> } };
}

const plain = (status: number, text: string) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } });

export async function onRequest({ request, env }: Context): Promise<Response> {
  const { hostname } = new URL(request.url);
  // Preview addresses of the website must not reach the real rooms.
  if (hostname !== SITE && !LOCAL.includes(hostname)) return plain(403, 'There are no rooms at this address.');
  if (!ORIGIN.test(request.headers.get('Origin') ?? '')) return plain(403, 'Not from this origin.');
  try {
    const answer = await env.ROOMS!.fetch(request);
    if (answer.status < 500) return answer;
  } catch {
    // No binding, no Worker behind it, or a used-up allowance.
  }
  return plain(503, 'The race server cannot be reached.');
}
