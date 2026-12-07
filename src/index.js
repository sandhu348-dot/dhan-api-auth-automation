const AUTH = "https://auth.dhan.co";

function page(content, status = 200) {
  return new Response("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Dhan API connection</title><style>body{font-family:Arial;background:#f4f6f8;color:#17202a;padding:24px}main{max-width:720px;margin:30px auto;background:white;padding:28px;border-radius:14px;box-shadow:0 4px 24px #0001}p{line-height:1.55}.notice{background:#fff7df;padding:14px;border-radius:8px}.success{background:#e8f7ed;padding:14px;border-radius:8px}button{background:#1769e0;color:white;border:0;border-radius:8px;padding:13px 18px;font-size:16px;cursor:pointer}button:disabled{opacity:.6}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f3f5;padding:12px;border-radius:8px}</style></head><body><main>" + content + "</main></body></html>", {status, headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
}

function json(data, status = 200) {
  return Response.json(data, {status, headers:{"cache-control":"no-store"}});
}

async function startConsent(env) {
  if (!env.DHAN_CLIENT_ID || !env.DHAN_API_KEY || !env.DHAN_API_SECRET) {
    return json({error:"Missing Worker configuration. Add DHAN_CLIENT_ID, DHAN_API_KEY and DHAN_API_SECRET in Cloudflare Worker settings."}, 500);
  }
  const endpoint = new URL("/app/generate-consent", AUTH);
  endpoint.searchParams.set("client_id", env.DHAN_CLIENT_ID);
  const response = await fetch(endpoint, {method:"POST", headers:{"app_id":env.DHAN_API_KEY,"app_secret":env.DHAN_API_SECRET}});
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status !== "success" || !result.consentAppId) {
    return json({error:"Dhan did not create a consent session.", details:result}, 502);
  }
  const login = new URL("/login/consentApp-login", AUTH);
  login.searchParams.set("consentAppId", result.consentAppId);
  return json({loginUrl:login.toString()});
}

async function finishConsent(request, env) {
  const incoming = new URL(request.url);
  const tokenId = incoming.searchParams.get("tokenId") || incoming.searchParams.get("tokenid");
  if (!tokenId) return page("<h1>Dhan login incomplete</h1><p>No token ID was returned. Please start again.</p><a href=\"/\">Home</a>", 400);
  const endpoint = new URL("/app/consumeApp-consent", AUTH);
  endpoint.searchParams.set("tokenId", tokenId);
  const response = await fetch(endpoint, {headers:{"app_id":env.DHAN_API_KEY,"app_secret":env.DHAN_API_SECRET}});
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.accessToken) {
    return page("<h1>Token exchange failed</h1><p>Dhan did not return an access token. Confirm the Dhan Redirect URL exactly matches this site's /callback address, then retry.</p><a href=\"/\">Try again</a>", 502);
  }
  const token = JSON.stringify(String(result.accessToken));
  const expiry = JSON.stringify(String(result.expiryTime || "Not supplied"));
  const client = JSON.stringify(String(result.dhanClientId || env.DHAN_CLIENT_ID || ""));
  return page("<h1>Dhan connection successful</h1><div class=\"success\"><b>Access token received.</b><br>Client ID: <span id=\"client\"></span><br>Expiry: <span id=\"expiry\"></span></div><p class=\"notice\">Dhan API Key and API Secret do not directly authorize API calls. They obtain an access token. Dhan currently limits access-token validity to 24 hours.</p><p>Access token (keep private):</p><pre id=\"token\"></pre><button id=\"copy\">Copy access token</button><p><a href=\"/\">Home</a></p><script>const t=" + token + ";document.getElementById('token').textContent=t;document.getElementById('expiry').textContent=" + expiry + ";document.getElementById('client').textContent=" + client + ";document.getElementById('copy').onclick=async()=>{await navigator.clipboard.writeText(t);document.getElementById('copy').textContent='Copied';};</script>");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ok:true, service:"Dhan API Key authentication helper"});
    if (request.method === "POST" && url.pathname === "/connect") {
      try { return await startConsent(env); }
      catch { return json({error:"Could not contact Dhan authentication service."}, 502); }
    }
    if (request.method === "GET" && url.pathname === "/callback") {
      try { return await finishConsent(request, env); }
      catch { return page("<h1>Connection error</h1><p>Could not contact Dhan authentication service.</p><a href=\"/\">Home</a>", 502); }
    }
    if (request.method === "GET" && url.pathname === "/") {
      return page("<h1>Dhan API Key Authentication</h1><p>This helper is separate from the BSE 200 scanner and does not change it.</p><div class=\"notice\"><b>How it works:</b> Click Connect, sign in to Dhan and complete its authentication. Dhan redirects back here, and the app exchanges the one-time token ID for an access token.</div><p>Your API Key and API Secret remain server-side as Cloudflare secrets. Never paste them into this page or into ChatGPT.</p><button id=\"connect\">Connect to Dhan</button><p id=\"status\" role=\"status\"></p><script>document.getElementById('connect').onclick=async()=>{const b=document.getElementById('connect'),s=document.getElementById('status');b.disabled=true;s.textContent='Starting Dhan login…';try{const r=await fetch('/connect',{method:'POST'}),d=await r.json();if(!r.ok||!d.loginUrl)throw new Error(d.error||'Unable to start login');location.assign(d.loginUrl);}catch(e){s.textContent=e.message;b.disabled=false;}};</script>");
    }
    return new Response("Not found", {status:404});
  }
};
