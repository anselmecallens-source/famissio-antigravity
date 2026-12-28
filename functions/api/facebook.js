const DEFAULT_PAGE_ID = '108524034407006';
const GRAPH_VERSION = 'v21.0';
const CACHE_SECONDS = 900; // 15 min

function formatFrenchDate(isoString) {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Paris',
    }).format(new Date(isoString));
  } catch {
    return isoString?.slice(0, 10) || '';
  }
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function extractNumericId(raw) {
  if (!raw) return '';
  // Les IDs de posts Graph sont composites « PAGEID_POSTID » : garder le dernier segment.
  const parts = String(raw).match(/\d{10,}/g);
  return parts ? parts[parts.length - 1] : String(raw);
}

function normalizeGraphPosts(postsData, videosData) {
  const items = [];

  for (const post of postsData?.data || []) {
    const idNum = extractNumericId(post.id);
    if (!idNum) continue;
    const created = post.created_time || '';
    const message = (post.message || post.story || '').trim();
    const permalink = post.permalink_url || `https://www.facebook.com/${post.id}`;

    const images = [];
    const subAttachments = post.attachments?.data?.[0]?.subattachments?.data || [];
    if (subAttachments.length > 0) {
      for (const att of subAttachments) {
        if (att.media?.image?.src && att.type !== 'video') {
          images.push(att.media.image.src);
        }
      }
    } else if (post.attachments?.data?.[0]?.media?.image?.src && post.attachments?.data?.[0]?.type === 'photo') {
      images.push(post.attachments.data[0].media.image.src);
    } else if (post.full_picture && post.attachments?.data?.[0]?.type !== 'video_inline') {
      const attType = post.attachments?.data?.[0]?.type || '';
      if (!attType.includes('video') && !attType.includes('reel')) {
        images.push(post.full_picture);
      }
    }

    if (images.length === 0) continue;

    items.push({
      id: `post-${idNum}`,
      type: 'post',
      date: formatFrenchDate(created),
      isoDate: created.slice(0, 10),
      createdAt: created || undefined,
      text: message,
      images,
      url: permalink,
      source: 'graph-live',
    });
  }

  for (const vid of videosData?.data || []) {
    const idNum = extractNumericId(vid.id);
    if (!idNum) continue;
    const created = vid.created_time || '';
    const permalink = vid.permalink_url
      ? vid.permalink_url.startsWith('http')
        ? vid.permalink_url
        : `https://www.facebook.com${vid.permalink_url}`
      : `https://www.facebook.com/reel/${idNum}/`;
    const isReel = permalink.includes('/reel/');
    const thumb =
      vid.thumbnails?.data?.find((t) => t.is_preferred)?.uri ||
      vid.thumbnails?.data?.[0]?.uri ||
      vid.picture ||
      '';
    const w = vid.format?.[0]?.width || vid.thumbnails?.data?.[0]?.width || 0;
    const h = vid.format?.[0]?.height || vid.thumbnails?.data?.[0]?.height || 0;
    const embedAspect = w > 0 && h > 0 && w > h ? '16/9' : '9/16';

    items.push({
      id: `reel-${idNum}`,
      type: isReel ? 'reel' : 'video',
      date: formatFrenchDate(created),
      isoDate: created.slice(0, 10),
      createdAt: created || undefined,
      duration: formatDuration(vid.length),
      text: (vid.description || vid.title || '').trim(),
      thumbnail: thumb || undefined,
      url: permalink,
      embeddable: vid.embeddable !== false,
      ...(vid.embeddable === false && vid.source ? { videoSrc: vid.source } : {}),
      embedAspect,
      source: 'graph-live',
    });
  }

  // Deduplicate by numeric ID
  const map = new Map();
  for (const item of items) {
    const key = extractNumericId(item.id);
    if (!key) continue;
    if (!map.has(key) || (item.source === 'graph-live' && !map.get(key).text && item.text)) {
      map.set(key, item);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || a.isoDate || 0).getTime();
    const tb = new Date(b.createdAt || b.isoDate || 0).getTime();
    return tb - ta;
  });
}

export async function onRequestGet({ env }) {
  const token = env?.FACEBOOK_PAGE_TOKEN;
  const pageId = env?.FACEBOOK_PAGE_ID || DEFAULT_PAGE_ID;

  if (!token) {
    return new Response(
      JSON.stringify({ ok: true, mode: 'static', posts: [] }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=300',
        },
      }
    );
  }

  try {
    const postsParams = new URLSearchParams({
      access_token: token,
      limit: '25',
      fields: 'id,message,story,created_time,permalink_url,full_picture,attachments{type,media,subattachments{type,media}}',
    });
    const videosParams = new URLSearchParams({
      access_token: token,
      limit: '25',
      fields: 'id,description,title,created_time,permalink_url,length,embeddable,source,picture,thumbnails{uri,is_preferred,width,height}',
    });

    const [postsRes, videosRes] = await Promise.all([
      fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/published_posts?${postsParams}`),
      fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pageId}/videos?${videosParams}`),
    ]);

    if (!postsRes.ok || !videosRes.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          mode: 'static',
          posts: [],
          error: `Graph API status ${postsRes.status}/${videosRes.status}`,
        }),
        {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'public, max-age=120',
          },
        }
      );
    }

    const [postsData, videosData] = await Promise.all([
      postsRes.json(),
      videosRes.json(),
    ]);
    const posts = normalizeGraphPosts(postsData, videosData);

    return new Response(
      JSON.stringify({
        ok: true,
        mode: 'graph-live',
        updatedAt: new Date().toISOString(),
        posts,
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`,
        },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        mode: 'static',
        posts: [],
        error: err?.message || 'Unknown error',
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=120',
        },
      }
    );
  }
}
