const base = (process.argv[2] || "https://kinostream-preview.sexxx.workers.dev").replace(/\/$/, "");
const fail = (message) => { console.error("Preview verification failed:", message); process.exit(1); };
const request = async (path, init) => {
  const response = await fetch(base + path, {redirect: "follow", ...init});
  return response;
};
const json = async (response, label) => {
  try { return await response.json(); }
  catch { fail(label + " did not return JSON (HTTP " + response.status + ")"); }
};

const root = await request("/");
if (root.status !== 200) fail("storefront root returned HTTP " + root.status);

const sessionResponse = await request("/api/session");
if (!sessionResponse.ok) fail("/api/session returned HTTP " + sessionResponse.status);
const session = await json(sessionResponse, "admin session");
if (session.configured !== true) fail("admin session reports configured=false");

const invalidLogin = await request("/api/session/login", {
  method: "POST",
  headers: {"content-type": "application/json", origin: base},
  body: JSON.stringify({password: "invalid-preview-probe-not-a-real-secret"})
});
const invalidPayload = await json(invalidLogin, "admin login guard");
if (invalidLogin.status !== 401 || invalidPayload.error !== "invalid_credentials") {
  fail("admin login guard returned HTTP " + invalidLogin.status + " (" + (invalidPayload.error || "unknown") + ")");
}

for (const path of [
  "/api/public/live-rooms",
  "/api/public/creators",
  "/api/public/telegram/live",
  "/api/creator/me",
  "/api/creator/live/start",
  "/api/creator/live/end",
  "/api/telegram/live"
]) {
  const response = await request(path);
  if (response.status !== 404) fail("removed Live route " + path + " returned HTTP " + response.status);
}

const catalogResponse = await request("/api/video-catalog?limit=10");
if (!catalogResponse.ok) fail("HXX VOD catalog returned HTTP " + catalogResponse.status);
const catalog = await json(catalogResponse, "HXX catalog");
if (!Array.isArray(catalog.items)) fail("HXX catalog did not return an items array");
if (catalog.items.length === 0) fail("HXX catalog is reachable but contains zero publicly playable approved VOD items");
const video = catalog.items.find((item) => typeof item.id === "string");
if (!video) fail("HXX catalog returned no usable video ID");

if (typeof video.thumbnail_url !== "string" || !video.thumbnail_url.startsWith("https://")) {
  fail("first public VOD card has no real HTTPS poster");
}
const poster = await fetch(video.thumbnail_url, {headers: {range: "bytes=0-0"}, redirect: "follow"});
if (!poster.ok || !(poster.headers.get("content-type") || "").toLowerCase().startsWith("image/")) {
  fail("real poster returned HTTP " + poster.status + " or a non-image MIME type");
}

const playbackResponse = await request("/api/video-sources/" + encodeURIComponent(video.id) + "/playback");
if (!playbackResponse.ok) fail("HXX playback proxy returned HTTP " + playbackResponse.status);
const playback = await json(playbackResponse, "HXX playback");
if (typeof playback.stream_url !== "string" || !playback.stream_url.startsWith("https://")) {
  fail("HXX playback returned no safe HTTPS stream URL");
}
const media = await fetch(playback.stream_url, {headers: {range: "bytes=0-4095"}, redirect: "follow"});
if (!media.ok) fail("media source returned HTTP " + media.status);
const mediaType = (media.headers.get("content-type") || "").toLowerCase();
if (/\.m3u8(?:$|[?#])/i.test(playback.stream_url)) {
  const manifest = (await media.text()).trimStart();
  if (!manifest.startsWith("#EXTM3U")) fail("HLS source did not return a valid manifest");
} else if (!(mediaType.startsWith("video/") || mediaType.includes("octet-stream"))) {
  fail("MP4 source returned unexpected MIME type " + mediaType);
}

console.log(JSON.stringify({
  storefront: "ok",
  adminSessionConfigured: true,
  adminInvalidCredentialGuard: "401 as expected",
  disabledLiveRoutes: 7,
  publicVODItems: catalog.items.length,
  verifiedPoster: "image/*",
  playback: mediaType || "HLS manifest",
  videoId: video.id
}, null, 2));
