// The network call Better Auth's CIMD plugin uses to read a client's
// "Client ID Metadata Document": the small JSON file an AI app (Claude,
// ChatGPT) publishes at the URL it uses as its client_id.
//
// Better Auth ships a ready-made fetcher for Node only (it pins DNS answers
// through Node's own sockets). Workers have no raw sockets, so we write the
// Workers version ourselves, as the CIMD docs ask other runtimes to do.
//
// Why each rule exists:
// - HTTPS only: a client ID is a public HTTPS URL; anything else is refused.
// - No IP-literal or internal hostnames: a malicious "client ID" could point
//   at an internal address to make our server fetch it (SSRF). A Worker's
//   fetch goes out through Cloudflare's network, which can't reach private
//   networks, and we refuse the obvious internal names up front too.
// - Never follow redirects (301, 302, 303, 307, 308): the document must live
//   at exactly the URL that is the client ID, or anyone could redirect a
//   trusted-looking URL to a document they control. We hand the 3xx back so
//   the plugin rejects it.
// - 304 Not Modified passes through: the plugin re-checks a cached document
//   with If-None-Match, and 304 means "your copy is still good".
// - A 5-second timeout, reported with the error code the plugin looks for,
//   so it can fall back to a recently cached copy.

/** The shape Better Auth expects: fetch-like, returning a Response. */
type MetadataFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 5_000;

/** Hostnames a public client ID can never use. */
function isForbiddenHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  // Any IP literal (IPv4 dotted quad or IPv6 with colons). Real AI apps use
  // domain names, so refusing all IP literals is simplest and safest.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return true;
  }
  return false;
}

/** Thrown when a request can't even start, with a clear reason. */
export class CimdFetchError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "CimdFetchError";
  }
}

/**
 * Build the fetcher. `baseFetch` is only replaced in tests, so a test can
 * play the part of a client's web server.
 */
export function createCimdFetch(baseFetch: typeof fetch = fetch): MetadataFetch {
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());

    if (url.protocol !== "https:") {
      throw new CimdFetchError("Client ID Metadata Documents must use https.", "ERR_CIMD_INSECURE_URL");
    }
    if (url.username || url.password) {
      throw new CimdFetchError("Client ID URLs can't contain credentials.", "ERR_CIMD_FORBIDDEN_URL");
    }
    if (isForbiddenHost(url.hostname)) {
      throw new CimdFetchError("Client ID URLs must use a public domain name.", "ERR_CIMD_FORBIDDEN_HOST");
    }
    const method = (init.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      throw new CimdFetchError("Only GET and HEAD are allowed for client metadata.", "ERR_CIMD_FORBIDDEN_METHOD");
    }

    // Combine the plugin's own abort signal (if any) with our timeout.
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

    try {
      // redirect: "manual" means a 3xx comes back to us as-is and is never
      // followed. The plugin sees the 3xx status and refuses the document.
      return await baseFetch(url.toString(), { ...init, method, redirect: "manual", signal });
    } catch (error) {
      if (signal.aborted) {
        throw new CimdFetchError("Fetching the client metadata timed out.", "ERR_CIMD_REQUEST_ABORTED");
      }
      throw error;
    }
  };
}
