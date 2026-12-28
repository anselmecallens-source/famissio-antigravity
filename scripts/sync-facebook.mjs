import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT, 'src', 'data', 'facebookPosts.json');
const MEDIA_DIR = path.join(ROOT, 'public', 'assets', 'images', 'facebook');
const VIDEO_DIR = path.join(ROOT, 'public', 'assets', 'videos', 'facebook');

const PAGE_ID = process.env.FACEBOOK_PAGE_ID || '108524034407006';
const PAGE_URL = 'https://www.facebook.com/famissio';
const GRAPH_VERSION = 'v21.0';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DRY_RUN = process.argv.includes('--dry-run');
const CHECK_ONLY = process.argv.includes('--check');

function extractNumericId(raw) {
  if (!raw) return '';
  // Les IDs de posts Graph sont composites « PAGEID_POSTID » : garder le dernier segment.
  const parts = String(raw).match(/\d{10,}/g);
  return parts ? parts[parts.length - 1] : String(raw);
}

function formatFrenchDate(isoString) {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Paris',
    }).format(new Date(isoString));
  } catch {
    return String(isoString).slice(0, 10);
  }
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function decodeHtml(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function decodeJsonEscapedUrl(raw = '') {
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw.replace(/\\\//g, '/').replace(/\\u0025/g, '%').replace(/\\u0026/g, '&');
  }
}

function sortPosts(posts) {
  return [...posts].sort((a, b) => {
    const ta = new Date(a.createdAt || a.isoDate || 0).getTime();
    const tb = new Date(b.createdAt || b.isoDate || 0).getTime();
    if (tb !== ta) return tb - ta;
    return extractNumericId(b.id).localeCompare(extractNumericId(a.id));
  });
}

async function readDataset() {
  const raw = await fs.readFile(DATA_PATH, 'utf8');
  return JSON.parse(raw);
}

async function downloadImage(url, filename) {
  if (!url || !url.startsWith('http')) return null;
  if (DRY_RUN || CHECK_ONLY) {
    return `/assets/images/facebook/${filename}`;
  }
  await fs.mkdir(MEDIA_DIR, { recursive: true });
  const target = path.join(MEDIA_DIR, filename);
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    console.warn(`  ! Échec téléchargement ${filename}: HTTP ${res.status}`);
    return null;
  }
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('image')) {
    console.warn(`  ! Contenu non-image ignoré pour ${filename}: ${contentType}`);
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 2000) {
    console.warn(`  ! Image trop petite ignorée pour ${filename}: ${buf.byteLength} bytes`);
    return null;
  }
  await fs.writeFile(target, buf);
  return `/assets/images/facebook/${filename}`;
}

async function downloadVideo(url, filename) {
  if (!url || !url.startsWith('http')) return null;
  if (DRY_RUN || CHECK_ONLY) return `/assets/videos/facebook/${filename}`;
  await fs.mkdir(VIDEO_DIR, { recursive: true });
  const target = path.join(VIDEO_DIR, filename);
  try {
    await fs.access(target);
    return `/assets/videos/facebook/${filename}`;
  } catch { /* pas encore téléchargée */ }
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    console.warn(`  ! Échec téléchargement vidéo ${filename}: HTTP ${res.status}`);
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 10000 || buf.byteLength > 24 * 1024 * 1024) {
    console.warn(`  ! Vidéo ignorée ${filename}: ${buf.byteLength} bytes`);
    return null;
  }
  await fs.writeFile(target, buf);
  console.log(`  + Vidéo hébergée localement : ${filename} (${Math.round(buf.byteLength/1024)} Ko)`);
  return `/assets/videos/facebook/${filename}`;
}

async function probeVideoPlugin(videoUrl) {
  const pluginUrl =
    'https://www.facebook.com/plugins/video.php?' +
    new URLSearchParams({
      href: videoUrl,
      show_text: 'false',
      width: '225',
    }).toString();

  const res = await fetch(pluginUrl, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return { embeddable: false, embedAspect: '9/16', thumbnailUrl: null };
  const html = await res.text();

  const hasVideo = html.includes('video_id') || html.includes('hd_src') || html.includes('sd_src') || html.includes('playable_url');
  let embedAspect = '9/16';
  const padMatch = html.match(/padding-bottom:\s*([\d.]+)%/);
  if (padMatch) {
    const pct = parseFloat(padMatch[1]);
    if (pct > 0 && pct < 90) embedAspect = '16/9';
  }

  let thumbnailUrl = null;
  const thumbMatch =
    html.match(/background-image:\s*url\(([^)]+)\)/) ||
    html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/);
  if (thumbMatch) {
    thumbnailUrl = decodeHtml(thumbMatch[1].replace(/^['"]|['"]$/g, ''));
  }

  return {
    embeddable: hasVideo,
    embedAspect,
    thumbnailUrl,
  };
}

async function probeWatchPage(videoId) {
  const res = await fetch(`https://www.facebook.com/watch/?v=${videoId}`, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return null;
  const html = await res.text();

  const ctMatch = html.match(/"creation_time":(\d{10})/);
  const createdAt = ctMatch ? new Date(Number(ctMatch[1]) * 1000).toISOString() : '';

  const durMatch = html.match(/"playable_duration_in_ms":(\d+)/);
  const duration = durMatch ? formatDuration(Number(durMatch[1]) / 1000) : undefined;

  const titleMatch = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/);
  const descMatch = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/);
  let text = decodeHtml(descMatch?.[1] || '').trim();
  if (!text) {
    const rawTitle = decodeHtml(titleMatch?.[1] || '').trim();
    const cleaned = rawTitle.replace(/^\d[\d\s,.K]*vues\s*·?\s*/i, '').replace(/^\d[\d\s,.K]*réactions\s*\|\s*/i, '').replace(/\s*\|\s*Famissio.*$/i, '').replace(/^Famissio on Reels$/i, '').trim();
    text = cleaned;
  }

  const imgMatch = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/);
  const thumbnailUrl = imgMatch ? decodeHtml(imgMatch[1]) : null;

  return {
    createdAt,
    isoDate: createdAt ? createdAt.slice(0, 10) : '',
    date: createdAt ? formatFrenchDate(createdAt) : '',
    duration,
    text,
    thumbnailUrl,
  };
}

async function probePhotoPage(fbid) {
  const url = `https://www.facebook.com/photo.php?fbid=${fbid}&set=pb.${PAGE_ID}.-2207520000&type=3`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return null;
  const html = await res.text();
  if (html.includes('login_form') && !html.includes('photo_attachments_list') && !html.includes('"scontent')) {
    return null;
  }

  const postIdMatch = html.match(/"top_level_post_id":"(\d+)"/);
  const postId = postIdMatch?.[1] || fbid;
  const ctMatch = html.match(/"creation_time":(\d{10})/);
  const createdAt = ctMatch ? new Date(Number(ctMatch[1]) * 1000).toISOString() : '';

  const pfbidMatch = html.match(/https:\\\/\\\/www\.facebook\.com\\\/famissio\\\/posts\\\/(pfbid[A-Za-z0-9]+)/);
  const permalink = pfbidMatch
    ? `https://www.facebook.com/famissio/posts/${pfbidMatch[1]}`
    : `https://www.facebook.com/photo.php?fbid=${fbid}`;

  const descMatch = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/);
  const text = decodeHtml(descMatch?.[1] || '').trim();

  const imgMatches = [...html.matchAll(/"uri":"(https:\\\/\\\/scontent[^"]+)"/g)].map((m) =>
    decodeJsonEscapedUrl(m[1])
  );
  const uniqueImgs = [...new Set(imgMatches)].filter((u) => !u.includes('p50x50') && !u.includes('s100x100'));

  return {
    postId,
    createdAt,
    isoDate: createdAt ? createdAt.slice(0, 10) : '',
    date: createdAt ? formatFrenchDate(createdAt) : '',
    text,
    url: permalink,
    imageUrl: uniqueImgs[0] || null,
  };
}

async function fetchAllGraph(edge, params) {
  const items = [];
  let url = `https://graph.facebook.com/${GRAPH_VERSION}/${PAGE_ID}/${edge}?${params}`;
  for (let page = 0; url && page < 50; page++) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Graph ${edge} HTTP ${res.status}: ${await res.text()}`);
    const data = await res.json();
    items.push(...(data.data || []));
    url = data.paging?.next || null;
  }
  return items;
}

async function syncViaGraphApi(token, existingIds, existingById = new Map()) {
  console.log('Mode: Meta Graph API v21.0');
  const discovered = [];
  const updates = new Map();

  const postsParams = new URLSearchParams({
    access_token: token,
    limit: '50',
    fields: 'id,message,story,created_time,permalink_url,full_picture,attachments{type,media,subattachments{type,media}}',
  });
  const videosParams = new URLSearchParams({
    access_token: token,
    limit: '50',
    fields: 'id,description,title,created_time,permalink_url,length,embeddable,source,picture,thumbnails{uri,is_preferred,width,height}',
  });

  const [allPosts, allVideos] = await Promise.all([
    fetchAllGraph('published_posts', postsParams),
    fetchAllGraph('videos', videosParams),
  ]);
  console.log(`Graph API : ${allPosts.length} posts publiés, ${allVideos.length} vidéos (pagination complète).`);

  for (const vid of allVideos) {
    const numId = extractNumericId(vid.id);
    if (!numId) continue;
    if (existingIds.has(numId)) {
      const text = (vid.description || vid.title || '').trim();
      const existing = existingById.get(numId);
      let videoSrc;
      if (existing && existing.embeddable === false && !existing.videoSrc && vid.source) {
        videoSrc = await downloadVideo(vid.source, `reel-${numId}.mp4`);
      }
      updates.set(numId, {
        ...(videoSrc ? { videoSrc } : {}),
        ...(text ? { text } : {}),
        ...(vid.created_time
          ? { date: formatFrenchDate(vid.created_time), isoDate: vid.created_time.slice(0, 10), createdAt: vid.created_time }
          : {}),
        ...(formatDuration(vid.length) ? { duration: formatDuration(vid.length) } : {}),
      });
      continue;
    }

    const permalink = vid.permalink_url
      ? vid.permalink_url.startsWith('http')
        ? vid.permalink_url
        : `https://www.facebook.com${vid.permalink_url}`
      : `https://www.facebook.com/reel/${numId}/`;
    const isReel = permalink.includes('/reel/');
    const thumbSrc =
      vid.thumbnails?.data?.find((t) => t.is_preferred)?.uri ||
      vid.thumbnails?.data?.[0]?.uri ||
      vid.picture;
    const localThumb = thumbSrc ? await downloadImage(thumbSrc, `reel-${numId}.jpg`) : null;
    const plugin = await probeVideoPlugin(permalink);
    const embeddable = vid.embeddable !== false && plugin.embeddable;
    const videoSrc = !embeddable && vid.source
      ? await downloadVideo(vid.source, `reel-${numId}.mp4`)
      : null;

    discovered.push({
      id: `reel-${numId}`,
      type: isReel ? 'reel' : 'video',
      date: formatFrenchDate(vid.created_time),
      isoDate: (vid.created_time || '').slice(0, 10),
      createdAt: vid.created_time || undefined,
      duration: formatDuration(vid.length),
      text: (vid.description || vid.title || '').trim(),
      thumbnail: localThumb || undefined,
      url: permalink,
      embeddable,
      ...(videoSrc ? { videoSrc } : {}),
      embedAspect: plugin.embedAspect,
    });
    existingIds.add(numId);
  }

  for (const post of allPosts) {
    const numId = extractNumericId(post.id);
    if (!numId) continue;
    if (existingIds.has(numId)) {
      const text = (post.message || post.story || '').trim();
      if (!updates.has(numId)) {
        updates.set(numId, {
          ...(text ? { text } : {}),
          ...(post.created_time
            ? { date: formatFrenchDate(post.created_time), isoDate: post.created_time.slice(0, 10), createdAt: post.created_time }
            : {}),
          ...(post.permalink_url ? { url: post.permalink_url } : {}),
        });
      }
      continue;
    }

    const att = post.attachments?.data?.[0];
    const attType = att?.type || '';
    if (attType.includes('video') || attType.includes('reel')) continue;

    const remoteImages = [];
    const subs = att?.subattachments?.data || [];
    if (subs.length > 0) {
      for (const s of subs) {
        if (s.media?.image?.src && s.type !== 'video') {
          remoteImages.push(s.media.image.src);
        }
      }
    } else if (att?.media?.image?.src) {
      remoteImages.push(att.media.image.src);
    } else if (post.full_picture) {
      remoteImages.push(post.full_picture);
    }

    if (remoteImages.length === 0) continue;
    const localImages = [];
    for (let i = 0; i < remoteImages.length; i++) {
      const saved = await downloadImage(
        remoteImages[i],
        `post-${numId}-${String(i + 1).padStart(2, '0')}.jpg`
      );
      if (saved) localImages.push(saved);
    }
    if (localImages.length === 0) continue;

    discovered.push({
      id: `post-${numId}`,
      type: 'post',
      date: formatFrenchDate(post.created_time),
      isoDate: (post.created_time || '').slice(0, 10),
      createdAt: post.created_time || undefined,
      text: (post.message || post.story || '').trim(),
      images: localImages,
      url: post.permalink_url || `https://www.facebook.com/${post.id}`,
    });
    existingIds.add(numId);
  }

  // Albums photos (anciens albums inclus, absents de published_posts)
  const albumsParams = new URLSearchParams({
    access_token: token,
    limit: '50',
    fields: 'id,name,description,created_time,link,count,photos.limit(100){images,name,created_time}',
  });
  let allAlbums = [];
  try {
    allAlbums = await fetchAllGraph('albums', albumsParams);
  } catch (err) {
    console.warn(`  ! Albums non récupérés : ${err.message}`);
  }
  console.log(`Graph API : ${allAlbums.length} albums photos.`);
  const skipAlbum = /photos de profil|photos de couverture|profile pictures|cover photos|photos du journal|timeline photos|téléchargements mobiles|mobile uploads|^photos$/i;
  for (const album of allAlbums) {
    const numId = extractNumericId(album.id);
    if (!numId || numId === PAGE_ID || existingIds.has(numId)) continue;
    if (!album.count || skipAlbum.test((album.name || '').trim())) continue;
    const remoteImages = [];
    for (const photo of album.photos?.data || []) {
      const best = (photo.images || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0];
      if (best?.source) remoteImages.push(best.source);
    }
    if (remoteImages.length === 0) continue;
    const localImages = [];
    for (let i = 0; i < remoteImages.length; i++) {
      const saved = await downloadImage(
        remoteImages[i],
        `post-${numId}-${String(i + 1).padStart(2, '0')}.jpg`
      );
      if (saved) localImages.push(saved);
    }
    if (localImages.length === 0) continue;
    discovered.push({
      id: `post-${numId}`,
      type: 'post',
      date: formatFrenchDate(album.created_time),
      isoDate: (album.created_time || '').slice(0, 10),
      createdAt: album.created_time || undefined,
      text: (album.description || album.name || '').trim(),
      images: localImages,
      url: album.link || `https://www.facebook.com/media/set/?set=a.${numId}`,
    });
    existingIds.add(numId);
  }

  return { discovered, updates };
}

async function dismissSoftDialog(page) {
  try {
    const closeBtn = page.locator('[role="dialog"] [aria-label="Fermer"], [role="dialog"] [aria-label="Close"]').first();
    if (await closeBtn.isVisible({ timeout: 2500 })) {
      await closeBtn.click();
      await page.waitForTimeout(800);
    }
  } catch {
    // Aucun dialogue fermable affiché
  }
}

async function syncViaPublicPlaywright(existingIds) {
  console.log('Mode: Synchronisation publique (sans FACEBOOK_PAGE_TOKEN)');
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.log('Playwright non installé localement — aucun navigateur lancé. Installez playwright ou configurez FACEBOOK_PAGE_TOKEN.');
    return [];
  }

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({
    locale: 'fr-FR',
    userAgent: USER_AGENT,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();

  const videoIds = new Set();
  const photoIds = new Set();

  const targets = [
    PAGE_URL,
    `${PAGE_URL}/videos/`,
    `${PAGE_URL}/photos`,
  ];

  try {
    for (const url of targets) {
      console.log(`Lecture publique : ${url}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2500);
      await dismissSoftDialog(page);

      // Si un mur de connexion bloque complètement le contenu, on s'arrête proprement.
      const bodyText = await page.locator('body').innerText().catch(() => '');
      if (bodyText.length < 200 && /Se connecter|Log in/i.test(bodyText)) {
        console.warn(`  ! Accès public bloqué par un mur de connexion sur ${url} — arrêt propre.`);
        continue;
      }

      // Petit scroll pour charger les dernières publications visibles publiquement
      for (let i = 0; i < 3; i++) {
        // eslint-disable-next-line no-undef
        await page.evaluate(() => window.scrollBy(0, 900));
        await page.waitForTimeout(1000);
      }

      const links = await page.evaluate(() =>
        // eslint-disable-next-line no-undef
        Array.from(document.querySelectorAll('a[href]')).map((a) => a.href)
      );

      for (const href of links) {
        const reelMatch = href.match(/\/reel\/(\d{10,})/);
        if (reelMatch) videoIds.add(reelMatch[1]);
        const vidMatch = href.match(/\/videos\/(?:pcb\.\d+\/)?(\d{10,})/);
        if (vidMatch) videoIds.add(vidMatch[1]);
        const photoMatch = href.match(/[?&]fbid=(\d{10,})/);
        if (photoMatch) photoIds.add(photoMatch[1]);
      }
    }
  } finally {
    await browser.close();
  }

  console.log(`Découverts publiquement : ${videoIds.size} vidéos/réels, ${photoIds.size} photos.`);
  const discovered = [];

  for (const vidId of videoIds) {
    if (existingIds.has(vidId)) continue;
    console.log(`  + Nouvelle vidéo/réel détectée : ${vidId}`);
    const reelUrl = `https://www.facebook.com/reel/${vidId}/`;
    const [plugin, watch] = await Promise.all([
      probeVideoPlugin(reelUrl),
      probeWatchPage(vidId),
    ]);
    const thumbSrc = watch?.thumbnailUrl || plugin.thumbnailUrl;
    const localThumb = thumbSrc ? await downloadImage(thumbSrc, `reel-${vidId}.jpg`) : null;
    if (!localThumb && !watch?.createdAt) continue;

    discovered.push({
      id: `reel-${vidId}`,
      type: 'reel',
      date: watch?.date || formatFrenchDate(new Date().toISOString()),
      isoDate: watch?.isoDate || new Date().toISOString().slice(0, 10),
      createdAt: watch?.createdAt || undefined,
      duration: watch?.duration,
      text: watch?.text || 'Nouveau réel publié sur la page Facebook de Famissio.',
      thumbnail: localThumb || undefined,
      url: reelUrl,
      embeddable: plugin.embeddable,
      embedAspect: plugin.embedAspect,
    });
    existingIds.add(vidId);
  }

  const photosByPost = new Map();
  for (const fbid of photoIds) {
    if (existingIds.has(fbid)) continue;
    const meta = await probePhotoPage(fbid);
    if (!meta || !meta.imageUrl || existingIds.has(meta.postId)) continue;
    if (!photosByPost.has(meta.postId)) {
      photosByPost.set(meta.postId, { ...meta, images: [] });
    }
    photosByPost.get(meta.postId).images.push(meta.imageUrl);
  }

  for (const [postId, album] of photosByPost.entries()) {
    console.log(`  + Nouvel album photo détecté : ${postId} (${album.images.length} photo(s))`);
    const localImages = [];
    const uniqueUrls = [...new Set(album.images)];
    for (let i = 0; i < uniqueUrls.length; i++) {
      const saved = await downloadImage(
        uniqueUrls[i],
        `post-${postId}-${String(i + 1).padStart(2, '0')}.jpg`
      );
      if (saved) localImages.push(saved);
    }
    if (localImages.length === 0) continue;

    discovered.push({
      id: `post-${postId}`,
      type: 'post',
      date: album.date || formatFrenchDate(new Date().toISOString()),
      isoDate: album.isoDate || new Date().toISOString().slice(0, 10),
      createdAt: album.createdAt || undefined,
      text: album.text || 'Nouvelle publication photo sur la page Facebook de Famissio.',
      images: localImages,
      url: album.url,
    });
    existingIds.add(postId);
  }

  return discovered;
}

async function main() {
  const dataset = await readDataset();
  const existingPosts = Array.isArray(dataset.posts) ? dataset.posts : [];

  if (CHECK_ONLY) {
    console.log(`Dataset valide : ${existingPosts.length} publications enregistrées.`);
    const ids = existingPosts.map((p) => extractNumericId(p.id));
    const unique = new Set(ids);
    if (unique.size !== ids.length) {
      throw new Error(`Doublons détectés dans ${DATA_PATH} (${ids.length} vs ${unique.size})`);
    }
    console.log('Aucun doublon détecté.');
    return;
  }

  const existingIds = new Set(existingPosts.map((p) => extractNumericId(p.id)).filter(Boolean));
  const token = process.env.FACEBOOK_PAGE_TOKEN;

  let newPosts = [];
  let updates = new Map();
  if (token) {
    ({ discovered: newPosts, updates } = await syncViaGraphApi(token, existingIds, new Map(existingPosts.map((p) => [extractNumericId(p.id), p]))));
  } else {
    newPosts = await syncViaPublicPlaywright(existingIds);
  }

  let refreshed = 0;
  const refreshedExisting = existingPosts.map((post) => {
    const upd = updates.get(extractNumericId(post.id));
    if (!upd || Object.keys(upd).length === 0) return post;
    const changed = Object.entries(upd).some(([k, v]) => post[k] !== v);
    if (!changed) return post;
    refreshed++;
    return { ...post, ...upd };
  });

  if (newPosts.length === 0 && refreshed === 0) {
    console.log('Aucune nouvelle publication ni mise à jour détectée — dataset inchangé.');
    return;
  }

  const merged = sortPosts([...newPosts, ...refreshedExisting]);
  const updated = {
    ...dataset,
    updatedAt: new Date().toISOString(),
    posts: merged,
  };

  console.log(`${newPosts.length} nouvelle(s) publication(s) ajoutée(s), ${refreshed} rafraîchie(s) (total : ${merged.length}).`);
  if (DRY_RUN) {
    console.log('Mode --dry-run : aucun fichier modifié.');
    return;
  }

  await fs.writeFile(DATA_PATH, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  console.log(`Fichier mis à jour : ${DATA_PATH}`);
}

main().catch((err) => {
  console.error('Erreur sync-facebook :', err);
  process.exit(1);
});
