import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';

const SCOPE_TEXT: Record<string, string> = {
  'invoices:read': 'Read your invoices',
  offline_access: 'Stay signed in for up to 7 days',
};

/** Client names and scopes are chosen by whoever registers the client, so nothing reaches the page unescaped. */
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const page = (title: string, body: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
  body { max-width: 26rem; margin: 4rem auto; padding: 0 1rem; }
  h1 { font-size: 1.35rem; line-height: 1.3; }
  fieldset { border: 0; padding: 0; margin: 1.5rem 0; }
  legend { font-weight: 600; margin-bottom: .5rem; }
  label { display: block; padding: .75rem; border: 1px solid #8886; border-radius: .5rem; margin-bottom: .5rem; cursor: pointer; }
  label:has(:checked) { border-color: #1d6b57; outline: 1px solid #1d6b57; }
  small { opacity: .75; }
  button { font: inherit; padding: .6rem 1.2rem; border-radius: .5rem; border: 1px solid #8886; background: none; color: inherit; cursor: pointer; }
  button[value=allow] { background: #1d6b57; border-color: #1d6b57; color: #fff; }
</style>
<body>${body}</body>
</html>`;

const CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

export function signInPage(
  details: ConsentDescription,
  users: { id: string; name: string; company: string }[],
  consent: { handle: string; headers: Headers },
): Response {
  const name = escape(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : 'This app registered itself; its name is not verified.';
  const target = details.redirectIsLoopback
    ? 'Access goes to an app on this computer. Continue only if you just started signing in from it.'
    : `Access goes to <strong>${escape(details.redirectHost)}</strong>.`;
  const accounts = users
    .map(
      (user, index) =>
        `<label><input type="radio" name="user" value="${escape(user.id)}"${index === 0 ? ' checked' : ''}> ` +
        `${escape(user.name)} <small>${escape(user.company)}</small></label>`,
    )
    .join('');
  const scopes = details.scope.map((scope) => `<li>${escape(SCOPE_TEXT[scope] ?? scope)}</li>`).join('');

  consent.headers.set('Content-Type', 'text/html; charset=utf-8');
  consent.headers.set('Content-Security-Policy', CSP);
  return new Response(
    page(
      `Allow ${name}?`,
      `<h1>Allow ${name} to read your invoices?</h1>
      <p>${origin} ${target}</p>
      <ul>${scopes}</ul>
      <form method="post">
        <input type="hidden" name="handle" value="${escape(consent.handle)}">
        <fieldset><legend>Demo account</legend>${accounts}</fieldset>
        <button name="decision" value="allow">Allow</button>
        <button name="decision" value="deny">Deny</button>
      </form>
      <p><small>Demo sign-in without passwords. All data is invented.</small></p>`,
    ),
    { headers: consent.headers },
  );
}

export function messagePage(status: number, message: string): Response {
  return new Response(page('Sign-in', `<h1>Sign-in not possible</h1><p>${escape(message)}</p>`), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP },
  });
}
