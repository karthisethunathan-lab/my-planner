const admin = require("firebase-admin");

/**
 * Social numbers for the admin dashboard's Social page: views, likes, comments, shares,
 * saves, profile visits and followers from Instagram, the Facebook Page and YouTube.
 *
 * Read-only. Runs every few hours and from the page's "Sync now"; each run saves the latest
 * numbers in admin_summary/social and a copy per day in social_daily/{YYYY-MM-DD} (India date),
 * so the page can show growth over 7 and 30 days.
 *
 * - Instagram + Facebook: one Meta token with read-only Page and Instagram insights access.
 *   The Page and its linked Instagram account are found from the token when not set.
 * - YouTube: public numbers with an API key (YouTube Data API v3) for the channel's handle or ID.
 *
 * Each platform is optional; one failing never stops the others. Meta renames insight metrics
 * from time to time, so each number tries the current name first and older names after it,
 * and a number Meta refuses is left out instead of failing the whole sync.
 */

const db = () => admin.firestore();
const settingsRef = () => db().collection("admin_config").doc("social");
const secretsRef = () => db().collection("admin_secrets").doc("social");
const latestRef = () => db().collection("admin_summary").doc("social");
const dailyCol = () => db().collection("social_daily");

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });
const MAX_POSTS = 60; // newest posts per platform
const GRAPH = "https://graph.facebook.com";
const YT = "https://www.googleapis.com/youtube/v3";

const istDate = (ms = Date.now()) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const clip = (s, len = 140) => String(s || "").replace(/\s+/g, " ").trim().slice(0, len);

// ── Settings ──

async function getSettings() {
  const [s, sec] = await Promise.all([settingsRef().get(), secretsRef().get()]);
  const settings = s.exists ? s.data() : {};
  const secrets = sec.exists ? sec.data() : {};
  return { settings, secrets: { metaToken: String(secrets.metaToken || ""), ytApiKey: String(secrets.ytApiKey || "") } };
}

async function getPublicSettings() {
  const { settings, secrets } = await getSettings();
  return {
    fbPageId: settings.fbPageId || "", igUserId: settings.igUserId || "", ytChannel: settings.ytChannel || "",
    metaTokenSaved: !!secrets.metaToken, metaTokenEnd: secrets.metaToken ? secrets.metaToken.slice(-4) : "",
    ytKeySaved: !!secrets.ytApiKey, ytKeyEnd: secrets.ytApiKey ? secrets.ytApiKey.slice(-4) : "",
    updatedAt: settings.updatedAt || null,
  };
}

/** Saves IDs; a secret is replaced by a new value, removed by "", kept when left out. */
async function saveSettings(input) {
  const e = input || {};
  const id = (v, re, label) => {
    const s = String(v ?? "").trim();
    if (s && !re.test(s)) throw httpError(400, `${label} is not valid.`);
    return s;
  };
  const clean = {
    fbPageId: id(e.fbPageId, /^\d{5,25}$/, "The Facebook Page ID"),
    igUserId: id(e.igUserId, /^\d{5,25}$/, "The Instagram account ID"),
    ytChannel: id(e.ytChannel, /^(@[A-Za-z0-9._-]{3,40}|UC[A-Za-z0-9_-]{22})$/, "The YouTube channel (an @handle or a UC… channel ID)"),
    updatedAt: new Date().toISOString(),
  };
  const secretPatch = {};
  for (const [key, re, label] of [["metaToken", /^[A-Za-z0-9_\-.|]{40,600}$/, "The Meta token"], ["ytApiKey", /^[A-Za-z0-9_-]{30,60}$/, "The YouTube API key"]]) {
    if (typeof e[key] !== "string") continue;
    const v = e[key].trim();
    if (v && !re.test(v)) throw httpError(400, `${label} does not look right. Copy it again.`);
    secretPatch[key] = v;
  }
  await settingsRef().set(clean);
  if (Object.keys(secretPatch).length) await secretsRef().set({ ...secretPatch, savedAt: new Date().toISOString() }, { merge: true });
  return getPublicSettings();
}

// ── Meta (Graph API) ──

async function graph(path, params, token) {
  const qs = new URLSearchParams(params || {});
  const res = await fetch(`${GRAPH}/${path}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const err = new Error(body?.error?.message ? `Meta: ${String(body.error.message).slice(0, 180)}` : `Meta returned ${res.status}`);
    err.metaCode = body?.error?.code;
    throw err;
  }
  return body;
}

/** Sum of one insight's values (total_value or a list of daily values). */
function insightTotal(item) {
  if (!item) return null;
  if (item.total_value && item.total_value.value != null) return n(item.total_value.value);
  const vals = (item.values || []).map((v) => (typeof v.value === "number" ? v.value : null)).filter((v) => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
}

/**
 * Asks for several metrics at once; if Meta refuses the set, asks for each alone and keeps
 * the ones it gives. `remember` stores refused metric names so later calls skip them.
 */
async function metrics(path, names, extra, token, remember) {
  const wanted = names.filter((m) => !remember.has(m));
  const out = {};
  if (!wanted.length) return out;
  const read = (body) => { for (const it of body.data || []) out[it.name] = insightTotal(it); };
  try {
    read(await graph(path, { metric: wanted.join(","), ...extra }, token));
    return out;
  } catch {
    for (const m of wanted) {
      try { read(await graph(path, { metric: m, ...extra }, token)); } catch { remember.add(m); }
    }
    return out;
  }
}

/** First metric name in `names` that has a value. */
const firstOf = (obj, names) => { for (const k of names) if (obj[k] != null) return obj[k]; return null; };

async function resolveMeta(settings, token) {
  let pageId = settings.fbPageId;
  let pageToken = token;
  if (!pageId) {
    const acc = await graph("me/accounts", { fields: "id,name,access_token,instagram_business_account", limit: "10" }, token);
    const page = (acc.data || [])[0];
    if (!page) throw new Error("This token can't see any Facebook Page. Give it access to the Monthly Planner Page.");
    pageId = page.id;
    if (page.access_token) pageToken = page.access_token;
  } else {
    try {
      const p = await graph(pageId, { fields: "access_token" }, token);
      if (p.access_token) pageToken = p.access_token;
    } catch { /* a Page token already: use it as is */ }
  }
  const page = await graph(pageId, { fields: "name,link,followers_count,fan_count,instagram_business_account" }, pageToken);
  const igUserId = settings.igUserId || page.instagram_business_account?.id || "";
  return { pageId, pageToken, page, igUserId };
}

// Meta allows at most 30 days per insights request, so the window starts an hour inside it.
const DAYS = (d) => ({ since: String(Math.floor((Date.now() - d * 86400000 + 3600e3) / 1000)), until: String(Math.floor(Date.now() / 1000)) });

async function fetchInstagram(igUserId, token) {
  const refused = new Set();
  const acc = await graph(igUserId, { fields: "username,name,followers_count,media_count" }, token);
  const range = async (days) => {
    const m = await metrics(`${igUserId}/insights`, ["profile_views", "views", "reach", "accounts_engaged"], { period: "day", metric_type: "total_value", ...DAYS(days) }, token, refused);
    return { profileVisits: m.profile_views ?? null, views: m.views ?? null, reach: m.reach ?? null, engaged: m.accounts_engaged ?? null };
  };
  const [d7, d30] = [await range(7), await range(30)];

  const media = await graph(`${igUserId}/media`, { fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url", limit: String(MAX_POSTS) }, token);
  const posts = [];
  for (const m of media.data || []) {
    const ins = await metrics(`${m.id}/insights`, ["views", "reach", "saved", "shares", "total_interactions"], {}, token, refused);
    posts.push({
      platform: "instagram", id: m.id, url: m.permalink || "", title: clip(m.caption), publishedAt: m.timestamp || null,
      kind: m.media_product_type === "REELS" ? "Reel" : m.media_type === "VIDEO" ? "Video" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : "Post",
      thumb: m.thumbnail_url || (m.media_type === "IMAGE" ? m.media_url : "") || "",
      views: firstOf(ins, ["views"]), reach: ins.reach ?? null, likes: n(m.like_count), comments: n(m.comments_count),
      shares: ins.shares ?? null, saves: ins.saved ?? null,
    });
  }
  return {
    account: { name: acc.name || acc.username || "Instagram", handle: acc.username ? `@${acc.username}` : "", url: acc.username ? `https://www.instagram.com/${acc.username}/` : "", followers: n(acc.followers_count), postsCount: n(acc.media_count), last7: d7, last30: d30 },
    posts,
    unavailable: [...refused],
  };
}

/** Reactions, comments and shares of one Page post from its lifetime insights (counts only). */
async function postActions(postId, token, refused, sharesField) {
  const out = { likes: null, comments: null, shares: sharesField ?? null };
  const sum = (o) => (o && typeof o === "object" ? Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0) : n(o));
  for (const metric of ["post_reactions_by_type_total", "post_activity_by_action_type"]) {
    if (refused.has(metric)) continue;
    try {
      const body = await graph(`${postId}/insights`, { metric, period: "lifetime" }, token);
      const v = body.data?.[0]?.values?.[0]?.value;
      if (metric === "post_reactions_by_type_total") out.likes = sum(v);
      else if (v && typeof v === "object") {
        if (out.comments == null && v.comment != null) out.comments = n(v.comment);
        if (out.likes == null && v.like != null) out.likes = n(v.like);
        if (out.shares == null && v.share != null) out.shares = n(v.share);
      }
    } catch { refused.add(metric); }
  }
  return out;
}

async function fetchFacebook(meta) {
  const { pageId, pageToken, page } = meta;
  const refused = new Set();
  const range = async (days) => {
    const m = await metrics(`${pageId}/insights`, ["page_views_total", "page_media_view", "page_post_engagements"], { period: "day", ...DAYS(days) }, pageToken, refused);
    return { profileVisits: m.page_views_total ?? null, views: m.page_media_view ?? null, engaged: m.page_post_engagements ?? null };
  };
  const [d7, d30] = [await range(7), await range(30)];

  const posts = [];
  const seen = new Set();
  // Reels first: their plays come from video insights
  try {
    const reels = await graph(`${pageId}/video_reels`, { fields: "id,description,created_time,permalink_url,picture", limit: String(MAX_POSTS) }, pageToken);
    for (const v of reels.data || []) {
      const ins = await metrics(`${v.id}/video_insights`, ["blue_reels_play_count", "fb_reels_total_plays", "post_impressions_unique"], {}, pageToken, refused);
      let likes = null; let comments = null;
      try {
        const c = await graph(v.id, { fields: "likes.summary(true).limit(0),comments.summary(true).limit(0)" }, pageToken);
        likes = n(c.likes?.summary?.total_count); comments = n(c.comments?.summary?.total_count);
      } catch { /* counts not available */ }
      seen.add(String(v.id));
      posts.push({
        platform: "facebook", id: v.id, url: v.permalink_url ? (v.permalink_url.startsWith("http") ? v.permalink_url : `https://www.facebook.com${v.permalink_url}`) : "",
        title: clip(v.description), publishedAt: v.created_time || null, kind: "Reel", thumb: v.picture || "",
        views: firstOf(ins, ["blue_reels_play_count", "fb_reels_total_plays"]), reach: ins.post_impressions_unique ?? null,
        likes, comments, shares: null, saves: null,
      });
    }
  } catch (e) {
    if (e.metaCode !== 100) throw e; // 100: this Page has no reels edge; carry on with posts
  }

  // Reaction and comment totals count as other people's content (pages_read_user_content).
  // Without it, the counts come from the post's own insights instead.
  let feed;
  let fromInsights = false;
  try {
    feed = await graph(`${pageId}/posts`, { fields: "id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)", limit: String(MAX_POSTS) }, pageToken);
  } catch (e) {
    if (e.metaCode !== 10) throw e;
    fromInsights = true;
    feed = await graph(`${pageId}/posts`, { fields: "id,message,created_time,permalink_url,full_picture,shares", limit: String(MAX_POSTS) }, pageToken);
  }
  for (const p of feed.data || []) {
    const videoId = String(p.id).split("_")[1] || "";
    if (seen.has(videoId) || [...seen].some((id) => String(p.permalink_url || "").includes(id))) continue; // the same reel
    const ins = await metrics(`${p.id}/insights`, ["post_media_view", "post_impressions", "post_impressions_unique"], {}, pageToken, refused);
    posts.push({
      platform: "facebook", id: p.id, url: p.permalink_url || "", title: clip(p.message), publishedAt: p.created_time || null,
      kind: /\/(reel|videos)\//.test(p.permalink_url || "") ? "Video" : "Post", thumb: p.full_picture || "",
      views: firstOf(ins, ["post_media_view", "post_impressions"]), reach: ins.post_impressions_unique ?? null,
      ...(fromInsights ? await postActions(p.id, pageToken, refused, n(p.shares?.count)) : { likes: n(p.reactions?.summary?.total_count), comments: n(p.comments?.summary?.total_count), shares: n(p.shares?.count) ?? 0 }),
      saves: null,
    });
  }
  posts.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
  return {
    account: { name: page.name || "Facebook Page", handle: "", url: page.link || `https://www.facebook.com/${pageId}`, followers: n(page.followers_count) ?? n(page.fan_count), postsCount: null, last7: d7, last30: d30 },
    posts: posts.slice(0, MAX_POSTS),
    unavailable: [...refused],
  };
}

// ── YouTube (Data API v3, public numbers) ──

async function yt(path, params, key) {
  const qs = new URLSearchParams({ ...params, key });
  const res = await fetch(`${YT}/${path}?${qs}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body?.error?.message ? `YouTube: ${String(body.error.message).replace(/<[^>]+>/g, "").slice(0, 180)}` : `YouTube returned ${res.status}`);
  return body;
}

/** ISO 8601 duration (PT1M5S) in seconds. */
function seconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ""));
  if (!m) return null;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}

async function fetchYouTube(channel, key) {
  const ch = await yt("channels", { part: "snippet,statistics,contentDetails", ...(channel.startsWith("@") ? { forHandle: channel } : { id: channel }) }, key);
  const c = (ch.items || [])[0];
  if (!c) throw new Error(`YouTube: no channel found for ${channel}.`);
  const uploads = c.contentDetails?.relatedPlaylists?.uploads;
  const ids = [];
  if (uploads) {
    const list = await yt("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: "50" }, key);
    for (const it of list.items || []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
  }
  const posts = [];
  if (ids.length) {
    const vids = await yt("videos", { part: "snippet,statistics,contentDetails", id: ids.join(","), maxResults: "50" }, key);
    for (const v of vids.items || []) {
      const secs = seconds(v.contentDetails?.duration);
      const isShort = secs != null && secs <= 180;
      posts.push({
        platform: "youtube", id: v.id, url: isShort ? `https://youtube.com/shorts/${v.id}` : `https://youtu.be/${v.id}`,
        title: clip(v.snippet?.title), publishedAt: v.snippet?.publishedAt || null, kind: isShort ? "Short" : "Video",
        thumb: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || "",
        views: n(v.statistics?.viewCount), reach: null, likes: n(v.statistics?.likeCount), comments: n(v.statistics?.commentCount), shares: null, saves: null,
      });
    }
    posts.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
  }
  const hidden = c.statistics?.hiddenSubscriberCount;
  return {
    account: {
      name: c.snippet?.title || "YouTube", handle: c.snippet?.customUrl || (channel.startsWith("@") ? channel : ""),
      url: `https://www.youtube.com/${c.snippet?.customUrl || `channel/${c.id}`}`,
      followers: hidden ? null : n(c.statistics?.subscriberCount), postsCount: n(c.statistics?.videoCount), totalViews: n(c.statistics?.viewCount),
      last7: null, last30: null,
    },
    posts,
    unavailable: [],
  };
}

// ── Sync ──

async function syncSocial() {
  const { settings, secrets } = await getSettings();
  const prevSnap = await latestRef().get();
  const prev = prevSnap.exists ? prevSnap.data() : {};
  const now = new Date().toISOString();
  const next = { updatedAt: now, status: {}, platforms: {} };

  const run = async (name, enabled, offReason, fn) => {
    if (!enabled) { next.status[name] = { state: "off", message: offReason }; return; }
    try {
      next.platforms[name] = await fn();
      next.status[name] = { state: "ok", at: now, posts: next.platforms[name].posts.length, unavailable: next.platforms[name].unavailable };
    } catch (err) {
      const msg = String(err?.message || err).slice(0, 240);
      console.error(`social sync ${name}:`, msg);
      if (prev.platforms?.[name]) next.platforms[name] = prev.platforms[name];
      next.status[name] = { state: "error", at: now, message: msg, lastOk: prev.status?.[name]?.state === "ok" ? prev.status[name].at : prev.status?.[name]?.lastOk || null };
    }
  };

  let meta = null;
  let metaErr = null;
  if (secrets.metaToken) {
    try { meta = await resolveMeta(settings, secrets.metaToken); } catch (e) { metaErr = e; }
  }
  const metaStep = (fn) => async () => { if (metaErr) throw metaErr; return fn(); };
  await Promise.all([
    run("instagram", !!secrets.metaToken, "Add a Meta token", metaStep(() => {
      if (!meta.igUserId) throw new Error("No Instagram account is linked to this Facebook Page. Link it in Meta Business Suite, or enter the Instagram account ID.");
      return fetchInstagram(meta.igUserId, meta.pageToken);
    })),
    run("facebook", !!secrets.metaToken, "Add a Meta token", metaStep(() => fetchFacebook(meta))),
    run("youtube", !!(secrets.ytApiKey && (settings.ytChannel || "@MonthlyPlannerApp")), "Add a YouTube API key", () => fetchYouTube(settings.ytChannel || "@MonthlyPlannerApp", secrets.ytApiKey)),
  ]);

  await latestRef().set(next);
  await dailyCol().doc(istDate()).set(dailyCopy(next));
  return next;
}

/** The small per-day copy used for growth: followers and per-post numbers. */
function dailyCopy(data) {
  const out = { at: data.updatedAt, accounts: {}, posts: {} };
  for (const [p, v] of Object.entries(data.platforms || {})) {
    out.accounts[p] = { followers: v.account?.followers ?? null };
    for (const post of v.posts || []) out.posts[`${p}:${post.id}`] = { v: post.views ?? null, l: post.likes ?? null, c: post.comments ?? null, t: post.publishedAt ? istDate(Date.parse(post.publishedAt)) : null };
  }
  return out;
}

// ── Read for the page ──

/**
 * What one platform's posts gained between two daily copies, post by post: a post in both counts
 * its increase; a post published after the earlier day counts all of it; any other post missing
 * from the earlier copy counts nothing. So posts leaving the newest-posts window never make
 * the numbers go down.
 */
function gained(later, earlier, platform, key, earlierDate) {
  let total = 0;
  for (const [k, x] of Object.entries(later?.posts || {})) {
    if (!k.startsWith(`${platform}:`) || x[key] == null) continue;
    const before = earlier?.posts?.[k];
    if (before && before[key] != null) total += Math.max(0, x[key] - before[key]);
    else if (x.t && earlierDate && x.t > earlierDate) total += x[key];
  }
  return total;
}

async function getSocial() {
  const [latestSnap, settings] = await Promise.all([latestRef().get(), getPublicSettings()]);
  const latest = latestSnap.exists ? latestSnap.data() : null;
  const since = istDate(Date.now() - 31 * 86400000);
  const days = await dailyCol().where(admin.firestore.FieldPath.documentId(), ">=", since).get();
  const byDay = Object.fromEntries(days.docs.map((d) => [d.id, d.data()]));
  const dates = Object.keys(byDay).sort();

  const PLAT = ["instagram", "facebook", "youtube"];
  // Per platform, per day: followers, and views gained since the day before (for the chart).
  const series = dates.map((date, i) => {
    const d = byDay[date];
    const prevDate = dates[i - 1];
    const row = { date };
    for (const p of PLAT) {
      row[`${p}Followers`] = d.accounts?.[p]?.followers ?? null;
      row[`${p}Gained`] = prevDate ? gained(d, byDay[prevDate], p, "v", prevDate) : null;
    }
    return row;
  });
  // Change against the latest saved day at least N days back.
  const growth = {};
  const todayDate = dates[dates.length - 1];
  for (const span of [7, 30]) {
    const cutoff = istDate(Date.now() - span * 86400000);
    const baseDate = [...dates].reverse().find((x) => x <= cutoff) || null;
    growth[span] = { from: baseDate };
    for (const p of PLAT) {
      if (!baseDate || !todayDate) { growth[span][p] = { followers: null, views: null, likes: null, comments: null }; continue; }
      const now = byDay[todayDate];
      const base = byDay[baseDate];
      const f1 = now.accounts?.[p]?.followers;
      const f0 = base.accounts?.[p]?.followers;
      growth[span][p] = {
        followers: f1 != null && f0 != null ? f1 - f0 : null,
        views: gained(now, base, p, "v", baseDate), likes: gained(now, base, p, "l", baseDate), comments: gained(now, base, p, "c", baseDate),
      };
    }
  }
  return { latest, series, growth, settings, trackedSince: dates[0] || null };
}

module.exports = { getSocial, syncSocial, getPublicSettings, saveSettings, insightTotal, seconds, dailyCopy, _internal: { fetchInstagram, fetchFacebook, fetchYouTube, resolveMeta } };
