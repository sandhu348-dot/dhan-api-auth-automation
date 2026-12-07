const AUTH = "https://auth.dhan.co";
const API = "https://api.dhan.co";
const TOKEN_KEY = "dhan:current";

function page(content, status = 200) {
  return new Response("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Dhan API connection</title><style>body{font-family:Arial;background:#f4f6f8;color:#17202a;padding:24px}main{max-width:720px;margin:30px auto;background:white;padding:28px;border-radius:14px;box-shadow:0 4px 24px #0001}p{line-height:1.55}.notice{background:#fff7df;padding:14px;border-radius:8px}.success{background:#e8f7ed;padding:14px;border-radius:8px}button{background:#1769e0;color:white;border:0;border-radius:8px;padding:13px 18px;font-size:16px;cursor:pointer}button:disabled{opacity:.6}</style></head><body><main>" + content + "</main></body></html>", {status, headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store, max-age=0","referrer-policy":"no-referrer","x-content-type-options":"nosniff"}});
}
function json(data, status = 200) {
  return Response.json(data, {status, headers:{"cache-control":"no-store, max-age=0","pragma":"no-cache"}});
}
async function authorized(request, env) {
  const expected = env.DHAN_BRIDGE_SECRET;
  const supplied = request.headers.get("authorization") || "";
  if (!expected || !supplied.startsWith("Bearer ")) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
    crypto.subtle.digest("SHA-256", enc.encode(supplied.slice(7)))
  ]);
  const aa = new Uint8Array(a), bb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
async function startConsent(env) {
  if (!env.DHAN_CLIENT_ID || !env.DHAN_API_KEY || !env.DHAN_API_SECRET) return json({error:"Missing Worker configuration. Check DHAN_CLIENT_ID, DHAN_API_KEY and DHAN_API_SECRET."}, 500);
  const endpoint = new URL("/app/generate-consent", AUTH);
  endpoint.searchParams.set("client_id", env.DHAN_CLIENT_ID);
  const response = await fetch(endpoint, {method:"POST", headers:{"app_id":env.DHAN_API_KEY,"app_secret":env.DHAN_API_SECRET}});
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status !== "success" || !result.consentAppId) return json({error:"Dhan did not create a consent session."}, 502);
  const login = new URL("/login/consentApp-login", AUTH);
  login.searchParams.set("consentAppId", result.consentAppId);
  return json({loginUrl:login.toString()});
}
async function finishConsent(request, env) {
  if (!env.DHAN_TOKENS) return page("<h1>Storage is not connected</h1><p>Connect the DHAN_TOKENS KV namespace, then retry.</p><a href=\"/\">Home</a>", 500);
  const incoming = new URL(request.url);
  const tokenId = incoming.searchParams.get("tokenId") || incoming.searchParams.get("tokenid");
  if (!tokenId) return page("<h1>Dhan login incomplete</h1><p>No token ID was returned. Please start again.</p><a href=\"/\">Home</a>", 400);
  const endpoint = new URL("/app/consumeApp-consent", AUTH);
  endpoint.searchParams.set("tokenId", tokenId);
  const response = await fetch(endpoint, {headers:{"app_id":env.DHAN_API_KEY,"app_secret":env.DHAN_API_SECRET}});
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.accessToken) return page("<h1>Token exchange failed</h1><p>Dhan did not return an access token. Please retry.</p><a href=\"/\">Try again</a>", 502);
  const profileResponse = await fetch(new URL("/v2/profile", API), {headers:{"access-token":String(result.accessToken)}});
  if (!profileResponse.ok) return page("<h1>Dhan token validation failed</h1><p>Dhan did not accept the new access token. Please retry.</p><a href=\"/\">Try again</a>", 502);
  const profile = await profileResponse.json().catch(() => ({}));
  const clientId = String(profile.dhanClientId || result.dhanClientId || env.DHAN_CLIENT_ID || "");
  const expiryTime = String(result.expiryTime || "");
  const storedAt = new Date().toISOString();
  await env.DHAN_TOKENS.put(TOKEN_KEY, JSON.stringify({accessToken:String(result.accessToken),clientId,expiryTime,storedAt}), {expirationTtl:23 * 60 * 60});
  return page("<h1>Dhan connection successful</h1><div class=\"success\"><b>Access token validated and stored securely.</b><br>Client ID: " + escapeHtml(clientId || "Confirmed") + "<br>Expiry: " + escapeHtml(expiryTime || "Not supplied") + "</div><p class=\"notice\">The access token is stored in private Cloudflare KV. It is not displayed on this page.</p><p>The BSE 200 scanner has not been changed.</p><p><a href=\"/\">Home</a></p>");
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function getStoredToken(request, env) {
  if (!(await authorized(request, env))) return json({error:"Unauthorized"}, 401);
  if (!env.DHAN_TOKENS) return json({error:"Token storage is not configured"}, 503);
  const stored = await env.DHAN_TOKENS.get(TOKEN_KEY, "json");
  if (!stored) return json({error:"No stored token. Connect to Dhan first."}, 404);
  return json({accessToken:stored.accessToken,clientId:stored.clientId,expiryTime:stored.expiryTime,storedAt:stored.storedAt});
}
async function getStatus(request, env) {
  if (!(await authorized(request, env))) return json({error:"Unauthorized"}, 401);
  if (!env.DHAN_TOKENS) return json({configured:false,tokenStored:false});
  const stored = await env.DHAN_TOKENS.get(TOKEN_KEY, "json");
  return json({configured:true,tokenStored:!!stored,clientId:stored?.clientId || null,expiryTime:stored?.expiryTime || null,storedAt:stored?.storedAt || null});
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return json({ok:true,service:"Dhan API Key authentication helper",storageConfigured:!!env.DHAN_TOKENS,bridgeSecretConfigured:!!env.DHAN_BRIDGE_SECRET});
    if (request.method === "POST" && url.pathname === "/connect") {
      try { return await startConsent(env); } catch { return json({error:"Could not contact Dhan authentication service."}, 502); }
    }
    if (request.method === "GET" && url.pathname === "/callback") {
      try { return await finishConsent(request, env); } catch { return page("<h1>Connection error</h1><p>Could not complete and store the Dhan connection. Please retry.</p><a href=\"/\">Home</a>", 502); }
    }
    if (request.method === "GET" && url.pathname === "/internal/token") {
      try { return await getStoredToken(request, env); } catch { return json({error:"Could not retrieve stored token"}, 500); }
    }
    if (request.method === "GET" && url.pathname === "/internal/status") {
      try { return await getStatus(request, env); } catch { return json({error:"Could not read token status"}, 500); }
    }
    if (request.method === "GET" && url.pathname === "/check") {
      return page("<h1>Check Dhan token storage</h1><p>Enter the bridge secret you saved in Cloudflare. It is sent securely to this Worker and is not saved in this page.</p><input id=\"secret\" type=\"password\" autocomplete=\"off\" placeholder=\"DHAN_BRIDGE_SECRET\" style=\"box-sizing:border-box;width:100%;padding:12px;margin:8px 0 14px;border:1px solid #bbb;border-radius:8px\"><button id=\"check\">Check token status</button><pre id=\"result\" style=\"white-space:pre-wrap\"></pre><script>document.getElementById('check').onclick=async()=>{const b=document.getElementById('check'),s=document.getElementById('secret'),o=document.getElementById('result');b.disabled=true;o.textContent='Checking…';try{const r=await fetch('/internal/status',{headers:{Authorization:'Bearer '+s.value}});const d=await r.json();o.textContent=JSON.stringify(d,null,2);}catch(e){o.textContent='Could not check status. Please retry.';}finally{b.disabled=false;}};</script>");
    }
    if (request.method === "GET" && url.pathname === "/") {
      return page("<h1>Dhan API Key Authentication</h1><p>This helper is separate from the BSE 200 scanner and does not change it.</p><div class=\"notice\"><b>How it works:</b> Click Connect, sign in to Dhan and complete its authentication. Dhan redirects back here, and the app validates and stores the access token privately.</div><p>Your API Key and API Secret remain server-side as Cloudflare secrets. Never paste them into this page or into ChatGPT.</p><button id=\"connect\">Connect to Dhan</button><p id=\"status\" role=\"status\"></p><script>document.getElementById('connect').onclick=async()=>{const b=document.getElementById('connect'),s=document.getElementById('status');b.disabled=true;s.textContent='Starting Dhan login…';try{const r=await fetch('/connect',{method:'POST'}),d=await r.json();if(!r.ok||!d.loginUrl)throw new Error(d.error||'Unable to start login');window.top.location.assign(d.loginUrl);}catch(e){s.textContent=e.message;b.disabled=false;}};</script>");
    }
    return new Response("Not found", {status:404,headers:{"cache-control":"no-store"}});
  }
};
