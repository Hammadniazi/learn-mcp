// The two pages a person sees while connecting the server in Claude or
// ChatGPT. They are plain HTML with a little JavaScript, served by this
// Worker, so there's no front-end build.
//
// How they fit the OAuth flow:
// 1. The client sends the person to /api/auth/oauth2/authorize.
// 2. With no session yet, Better Auth redirects to /login, adding the
//    original request as a signed query string (`oauth_query`).
// 3. /login signs in (or signs up) and passes that signed query back, so
//    Better Auth continues the flow and redirects to /consent.
// 4. /consent shows which app is asking, and the person allows or denies.
//    Better Auth then redirects back to the client with a code, which the
//    client trades for an access token.
//
// Anything the client sent (its name, its scopes) is shown with textContent,
// never as HTML, because it comes from outside and can't be trusted.

const STYLE = `
  body { font-family: system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; }
  h1 { font-size: 1.4rem; }
  label { display: block; margin-top: .8rem; font-size: .9rem; }
  input { width: 100%; padding: .5rem; margin-top: .2rem; box-sizing: border-box; }
  button { margin-top: 1rem; padding: .55rem 1rem; cursor: pointer; }
  .muted { color: #59636e; font-size: .85rem; }
  .error { color: #b42318; min-height: 1.2rem; }
  code { background: #f0f2f4; padding: .1rem .3rem; border-radius: .2rem; }
`;

function page(title: string, body: string, script: string): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${STYLE}</style></head>
<body>${body}<script type="module">${script}</script></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Only our own inline script runs, and the page can't be framed by
      // another site (clickjacking a consent button).
      "content-security-policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    },
  });
}

// Shared helper for both pages: POST JSON to Better Auth, passing the signed
// OAuth query through, and follow the redirect it answers with.
const POST_AND_FOLLOW = `
  const oauthQuery = location.search.slice(1);
  async function postAndFollow(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ ...body, oauth_query: oauthQuery }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error_description || "Something went wrong (" + res.status + ").");
    if (data.url) { location.href = data.url; return; }
    throw new Error("Signed in, but there was nowhere to continue. Start the connection again from your AI app.");
  }
`;

export function loginPage(): Response {
  return page(
    "Sign in to Stockroom notes",
    `<h1>Sign in to Stockroom notes</h1>
     <p class="muted">An AI app wants to connect to your notes. Sign in first.</p>
     <form id="form">
       <label id="name-row" hidden>Your name<input id="name" autocomplete="name" maxlength="80"></label>
       <label>Email<input id="email" type="email" required autocomplete="email"></label>
       <label>Password<input id="password" type="password" required minlength="8" autocomplete="current-password"></label>
       <button id="submit" type="submit">Sign in</button>
     </form>
     <p class="error" id="error"></p>
     <p class="muted"><a href="#" id="toggle">New here? Create an account</a></p>`,
    `${POST_AND_FOLLOW}
     let signUp = false;
     const $ = (id) => document.getElementById(id);
     $("toggle").addEventListener("click", (e) => {
       e.preventDefault();
       signUp = !signUp;
       $("name-row").hidden = !signUp;
       $("name").required = signUp;
       $("submit").textContent = signUp ? "Create account" : "Sign in";
       $("toggle").textContent = signUp ? "Already have an account? Sign in" : "New here? Create an account";
     });
     $("form").addEventListener("submit", async (e) => {
       e.preventDefault();
       $("error").textContent = "";
       const email = $("email").value, password = $("password").value;
       try {
         if (signUp) await postAndFollow("/api/auth/sign-up/email", { name: $("name").value, email, password });
         else await postAndFollow("/api/auth/sign-in/email", { email, password });
       } catch (err) { $("error").textContent = err.message; }
     });`,
  );
}

export function consentPage(): Response {
  return page(
    "Allow access to your notes?",
    `<h1>Allow access to your notes?</h1>
     <p><strong id="client"></strong> wants to use your Stockroom notes as you.</p>
     <p class="muted">Permissions asked for: <code id="scopes"></code></p>
     <p class="muted">It will act in your current company, with your role there. You can remove the connection later in the app.</p>
     <button id="allow">Allow</button> <button id="deny">Deny</button>
     <p class="error" id="error"></p>`,
    `${POST_AND_FOLLOW}
     const params = new URLSearchParams(location.search);
     const $ = (id) => document.getElementById(id);
     // client_id is a URL (a Client ID Metadata Document); show it as text.
     $("client").textContent = params.get("client_id") || "An AI app";
     $("scopes").textContent = params.get("scope") || "(none)";
     async function answer(accept) {
       $("error").textContent = "";
       try { await postAndFollow("/api/auth/oauth2/consent", { accept }); }
       catch (err) { $("error").textContent = err.message; }
     }
     $("allow").addEventListener("click", () => answer(true));
     $("deny").addEventListener("click", () => answer(false));`,
  );
}
