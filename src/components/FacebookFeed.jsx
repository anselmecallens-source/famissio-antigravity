import { useState, useEffect, useMemo } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Film,
  Images,
  LayoutGrid,
  Facebook,
  Play,
} from 'lucide-react';
import { FACEBOOK_PAGE, FACEBOOK_POSTS } from '../data/facebookPosts';

const INITIAL_COUNT = 6;
const PAGE_STEP = 6;

/* ─── Helpers ─────────────────────────────────────────────────────────────── */

function extractNumericId(raw) {
  if (!raw) return '';
  // Les IDs de posts Graph sont composites « PAGEID_POSTID » : garder le dernier segment.
  const parts = String(raw).match(/\d{10,}/g);
  return parts ? parts[parts.length - 1] : String(raw);
}

function buildVideoEmbedUrl(url, width = 225) {
  if (!url) return null;
  return (
    'https://www.facebook.com/plugins/video.php?' +
    new URLSearchParams({
      href: url,
      show_text: 'false',
      width: String(width),
    }).toString()
  );
}

function mergePosts(basePosts, livePosts) {
  if (!Array.isArray(livePosts) || livePosts.length === 0) return basePosts;
  const byId = new Map();
  // Garder d'abord les archives locales (images HD locales fiables)
  for (const post of basePosts) {
    const key = extractNumericId(post.id);
    if (key) byId.set(key, post);
  }
  // Ajouter uniquement les publications vraiment nouvelles issues du flux temps réel
  for (const post of livePosts) {
    const key = extractNumericId(post.id);
    if (!key || byId.has(key)) continue;
    byId.set(key, post);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const ta = new Date(a.createdAt || a.isoDate || 0).getTime();
    const tb = new Date(b.createdAt || b.isoDate || 0).getTime();
    if (tb !== ta) return tb - ta;
    return extractNumericId(b.id).localeCompare(extractNumericId(a.id));
  });
}

/* ─── Lightbox plein écran ────────────────────────────────────────────────── */

function Lightbox({ images, startIndex, caption, onClose }) {
  const [idx, setIdx] = useState(startIndex);
  const count = images.length;

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && count > 1) setIdx((i) => (i + 1) % count);
      if (e.key === 'ArrowLeft' && count > 1) setIdx((i) => (i - 1 + count) % count);
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [count, onClose]);

  const navBtnStyle = {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    width: 44,
    height: 44,
    borderRadius: '50%',
    border: '1px solid rgba(255,255,255,0.2)',
    background: 'rgba(0,0,0,0.55)',
    color: '#fff',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'background 0.2s',
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visionneuse photo"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        background: 'rgba(10, 10, 12, 0.92)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer la visionneuse"
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          width: 42,
          height: 42,
          borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.25)',
          background: 'rgba(255,255,255,0.12)',
          color: '#fff',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <X size={20} />
      </button>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Photo précédente"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i - 1 + count) % count);
            }}
            style={{ ...navBtnStyle, left: 16 }}
          >
            <ChevronLeft size={24} />
          </button>
          <button
            type="button"
            aria-label="Photo suivante"
            onClick={(e) => {
              e.stopPropagation();
              setIdx((i) => (i + 1) % count);
            }}
            style={{ ...navBtnStyle, right: 16 }}
          >
            <ChevronRight size={24} />
          </button>
        </>
      )}

      <img
        src={images[idx]}
        alt=""
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '92vw',
          maxHeight: '80vh',
          objectFit: 'contain',
          borderRadius: 12,
          boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          display: 'block',
        }}
      />

      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          marginTop: 12,
          textAlign: 'center',
          color: 'rgba(255,255,255,0.85)',
          maxWidth: 640,
        }}
      >
        {count > 1 && (
          <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.6)' }}>
            {idx + 1} / {count}
          </p>
        )}
        {caption && (
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'rgba(255,255,255,0.85)' }}>
            {caption}
          </p>
        )}
      </div>
    </div>
  );
}

/* ─── Carrousel / Galerie photo intégrée ──────────────────────────────────── */

function PhotoCarousel({ images, caption, onOpenLightbox }) {
  const [slide, setSlide] = useState(0);
  const count = images.length;

  const arrowStyle = {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    width: 32,
    height: 32,
    borderRadius: '50%',
    border: 'none',
    background: 'rgba(17, 24, 39, 0.65)',
    color: '#fff',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
    transition: 'background 0.15s, transform 0.15s',
    zIndex: 2,
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '4 / 5',
        borderRadius: 12,
        overflow: 'hidden',
        background: '#f3f4f6',
      }}
    >
      <button
        type="button"
        onClick={() => onOpenLightbox(slide)}
        aria-label={`Agrandir la photo ${slide + 1} sur ${count}`}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          border: 'none',
          padding: 0,
          margin: 0,
          cursor: 'zoom-in',
          background: 'transparent',
        }}
      >
        <img
          src={images[slide]}
          alt={caption || `Photo Famissio ${slide + 1}`}
          loading="lazy"
          decoding="async"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center top',
            display: 'block',
            transition: 'transform 0.3s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'scale(1.02)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'scale(1)';
          }}
        />
      </button>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Diapositive précédente"
            onClick={(e) => {
              e.stopPropagation();
              setSlide((s) => (s - 1 + count) % count);
            }}
            style={{ ...arrowStyle, left: 8 }}
          >
            <ChevronLeft size={18} />
          </button>

          <button
            type="button"
            aria-label="Diapositive suivante"
            onClick={(e) => {
              e.stopPropagation();
              setSlide((s) => (s + 1) % count);
            }}
            style={{ ...arrowStyle, right: 8 }}
          >
            <ChevronRight size={18} />
          </button>

          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              padding: '12px 10px 8px',
              background: 'linear-gradient(to top, rgba(0,0,0,0.45), transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              pointerEvents: 'none',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' }}>
              {images.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Aller à la photo ${i + 1}`}
                  onClick={() => setSlide(i)}
                  style={{
                    width: i === slide ? 16 : 6,
                    height: 6,
                    borderRadius: 999,
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    background: i === slide ? '#ffffff' : 'rgba(255,255,255,0.45)',
                    transition: 'all 0.2s',
                  }}
                />
              ))}
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#fff',
                background: 'rgba(0,0,0,0.45)',
                padding: '2px 7px',
                borderRadius: 999,
              }}
            >
              {slide + 1}/{count}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/* ─── Lecteur Réel / Vidéo Facebook inline (1 clic, sans redirection) ──────── */

function InlineReelPlayer({ post }) {
  const [loaded, setLoaded] = useState(false);
  const isEmbeddable = post.embeddable !== false;
  const isLandscape = post.embedAspect === '16/9';
  const embedWidth = isLandscape ? 320 : 225;
  const embedUrl = isEmbeddable ? buildVideoEmbedUrl(post.url, embedWidth) : null;

  // Vidéo hébergée sur le site (embed Facebook bloqué, ex. musique sous licence) :
  // lecture directe sur place, comme les autres publications.
  if (post.videoSrc) {
    return (
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '4 / 5',
          borderRadius: 12,
          overflow: 'hidden',
          background: '#0f1115',
        }}
      >
        <video
          src={post.videoSrc}
          poster={post.thumbnail || undefined}
          controls
          playsInline
          preload="none"
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </div>
    );
  }

  // Pour les réels utilisant une musique sous licence bloquée en embed par Facebook
  if (!isEmbeddable) {
    return (
      <a
        href={post.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Regarder la vidéo sur Facebook : ${post.text || 'Réel Famissio'}`}
        style={{
          position: 'relative',
          display: 'block',
          width: '100%',
          aspectRatio: '4 / 5',
          borderRadius: 12,
          overflow: 'hidden',
          background: '#0f1115',
          textDecoration: 'none',
        }}
      >
        {post.thumbnail && (
          <img
            src={post.thumbnail}
            alt={post.text || 'Réel Facebook Famissio'}
            loading="lazy"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: post.objectPosition || 'center center',
              display: 'block',
            }}
          />
        )}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(to top, rgba(10,10,14,0.72) 0%, rgba(10,10,14,0.2) 50%, rgba(10,10,14,0.12) 100%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 16,
          }}
        >
          <span
            style={{
              width: 58,
              height: 58,
              borderRadius: '50%',
              background: 'rgba(200, 41, 4, 0.92)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            }}
          >
            <Play size={24} fill="#fff" style={{ marginLeft: 3 }} />
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'rgba(15, 17, 21, 0.8)',
              color: '#fff',
              fontSize: 12,
              fontWeight: 600,
              padding: '6px 12px',
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.2)',
            }}
          >
            <ExternalLink size={12} />
            Voir sur Facebook
          </span>
        </div>
        <span
          style={{
            position: 'absolute',
            bottom: 10,
            left: 10,
            right: 10,
            textAlign: 'center',
            fontSize: 10,
            color: 'rgba(255,255,255,0.85)',
            textShadow: '0 1px 4px rgba(0,0,0,0.7)',
          }}
        >
          Audio protégé · lecture directe sur Facebook
        </span>
      </a>
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '4 / 5',
        borderRadius: 12,
        overflow: 'hidden',
        background: '#0f1115',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Miniature locale affichée immédiatement pendant le chargement de l'embed */}
      {post.thumbnail && !loaded && (
        <img
          src={post.thumbnail}
          alt=""
          loading="lazy"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: 0.65,
            filter: 'blur(2px)',
          }}
        />
      )}

      {/* Arrière-plan flouté doux pour les vidéos paysage 16:9 */}
      {isLandscape && post.thumbnail && (
        <img
          src={post.thumbnail}
          alt=""
          aria-hidden="true"
          loading="lazy"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: 0.28,
            filter: 'blur(14px)',
            transform: 'scale(1.1)',
          }}
        />
      )}

      {/* Conteneur au ratio natif exact (9:16 pour Réels, 16:9 pour Vidéos paysage) */}
      <div
        style={{
          position: 'relative',
          ...(isLandscape
            ? { width: '100%', aspectRatio: '16 / 9' }
            : { height: '100%', aspectRatio: '9 / 16', maxWidth: '100%' }),
          background: '#000',
          overflow: 'hidden',
          borderRadius: 8,
          zIndex: 1,
        }}
      >
        {embedUrl && (
          <iframe
            src={embedUrl}
            title={post.text || 'Vidéo Facebook Famissio'}
            loading="lazy"
            onLoad={() => setLoaded(true)}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              border: 'none',
              display: 'block',
            }}
            allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
            allowFullScreen
          />
        )}
      </div>
    </div>
  );
}

/* ─── Carte d'une publication ─────────────────────────────────────────────── */

function FbPostCard({ post, onOpenLightbox }) {
  const isVideoLike = post.type === 'reel' || post.type === 'video';
  const isVideo = post.type === 'video';
  const isEmbeddable = post.embeddable !== false;
  const hasImages = !isVideoLike && Array.isArray(post.images) && post.images.length > 0;

  return (
    <article
      style={{
        background: '#fff',
        borderRadius: 16,
        border: '1px solid #eceef2',
        boxShadow: '0 4px 18px rgba(15, 23, 42, 0.05)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        transition: 'box-shadow 0.2s ease, transform 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.boxShadow = '0 10px 28px rgba(15, 23, 42, 0.1)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.boxShadow = '0 4px 18px rgba(15, 23, 42, 0.05)';
      }}
    >
      {/* En-tête de la carte */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '14px 14px 10px',
        }}
      >
        <img
          src={FACEBOOK_PAGE.avatar}
          alt="Famissio"
          loading="lazy"
          style={{
            width: 38,
            height: 38,
            borderRadius: '50%',
            objectFit: 'contain',
            background: '#fff8f4',
            padding: 4,
            border: '1px solid #ffe4d6',
            flexShrink: 0,
          }}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <p
            style={{
              margin: 0,
              fontSize: 13,
              fontWeight: 700,
              color: '#1a1a1a',
              lineHeight: 1.25,
            }}
          >
            {FACEBOOK_PAGE.name}
          </p>
          <time style={{ fontSize: 11, color: '#6b7280' }} dateTime={post.isoDate}>
            {post.date}
          </time>
        </div>

        <span
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 10,
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            color: isVideoLike ? '#1877f2' : '#c82904',
            background: isVideoLike ? '#eff6ff' : '#fff4ef',
            borderRadius: 999,
            padding: '4px 9px',
          }}
        >
          {isVideoLike ? (
            <>
              <Film size={12} />
              {isVideo
                ? post.duration
                  ? `Vidéo · ${post.duration}`
                  : 'Vidéo'
                : post.duration
                  ? `Réel · ${post.duration}`
                  : 'Réel'}
            </>
          ) : (
            <>
              <Images size={12} />
              {post.images?.length > 1 ? `${post.images.length} photos` : 'Photo'}
            </>
          )}
        </span>
      </div>

      {/* Texte (padding sur le wrapper, pas sur le p clamped pour éviter le débordement) */}
      <div style={{ padding: '0 14px 12px' }}>
        <p
          title={post.text}
          style={{
            margin: 0,
            fontSize: 13,
            lineHeight: 1.5,
            color: '#374151',
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            minHeight: '4.5em',
          }}
        >
          {post.text}
        </p>
      </div>

      {/* Média */}
      <div style={{ padding: '0 12px 12px' }}>
        {isVideoLike ? (
          <InlineReelPlayer post={post} />
        ) : hasImages ? (
          <PhotoCarousel
            images={post.images}
            caption={post.text}
            onOpenLightbox={(idx) =>
              onOpenLightbox({
                images: post.images,
                index: idx,
                caption: post.text,
              })
            }
          />
        ) : null}
      </div>

      {/* Pied de carte */}
      <div
        style={{
          marginTop: 'auto',
          borderTop: '1px solid #f3f4f6',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <span style={{ fontSize: 11, color: '#9ca3af', fontWeight: 500 }}>
          {isVideoLike
            ? isEmbeddable || post.videoSrc
              ? 'Lecture directe sur le site'
              : 'Ouverture sur Facebook'
            : 'Cliquer pour agrandir'}
        </span>

        <a
          href={post.url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 11,
            fontWeight: 600,
            color: '#6b7280',
            textDecoration: 'none',
            transition: 'color 0.15s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = '#1877f2';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = '#6b7280';
          }}
        >
          <ExternalLink size={12} />
          Facebook
        </a>
      </div>
    </article>
  );
}

/* ─── Composant principal ─────────────────────────────────────────────────── */

export default function FacebookFeed() {
  const [filter, setFilter] = useState('all'); // 'all' | 'reel' | 'post'
  const [visibleCount, setVisibleCount] = useState(INITIAL_COUNT);
  const [lightbox, setLightbox] = useState(null);
  const [livePosts, setLivePosts] = useState([]);

  // Optionnel : fusionne automatiquement les toutes dernières publications
  // si la fonction Cloudflare Pages `/api/facebook` est configurée avec FACEBOOK_PAGE_TOKEN.
  useEffect(() => {
    let active = true;
    fetch('/api/facebook')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active || !payload || !Array.isArray(payload.posts) || payload.posts.length === 0) {
          return;
        }
        setLivePosts(payload.posts);
      })
      .catch(() => {
        // Mode statique normal : aucune erreur visible pour le visiteur.
      });
    return () => {
      active = false;
    };
  }, []);

  const allPosts = useMemo(() => mergePosts(FACEBOOK_POSTS, livePosts), [livePosts]);

  const reelCount = allPosts.filter((p) => p.type === 'reel' || p.type === 'video').length;
  const photoCount = allPosts.filter((p) => p.type === 'post').length;

  const filteredPosts = allPosts.filter((p) => {
    if (filter === 'reel') return p.type === 'reel' || p.type === 'video';
    if (filter === 'post') return p.type === 'post';
    return true;
  });

  const displayedPosts = filteredPosts.slice(0, visibleCount);
  const hasMore = visibleCount < filteredPosts.length;
  const isExpanded = visibleCount > INITIAL_COUNT && filteredPosts.length > INITIAL_COUNT;

  const selectFilter = (nextFilter) => {
    setFilter(nextFilter);
    setVisibleCount(INITIAL_COUNT);
  };

  const tabs = [
    { id: 'all', label: `Tout (${allPosts.length})`, icon: LayoutGrid },
    { id: 'reel', label: `Réels & Vidéos (${reelCount})`, icon: Film },
    { id: 'post', label: `Photos (${photoCount})`, icon: Images },
  ];

  return (
    <section
      aria-label="Actualités de Famissio sur Facebook"
      style={{
        borderTop: '1px solid #e5e7eb',
        background: 'linear-gradient(to bottom, #f9fafb, #fff8f4)',
        padding: '56px 0',
      }}
    >
      <style>{`
        .fb-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 20px;
          align-items: stretch;
        }
        @media (min-width: 640px) {
          .fb-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }
        @media (min-width: 1024px) {
          .fb-grid {
            grid-template-columns: repeat(3, 1fr);
          }
        }
      `}</style>

      <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 20px' }}>
        {/* En-tête de section */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <img
              src={FACEBOOK_PAGE.avatar}
              alt=""
              loading="lazy"
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                objectFit: 'contain',
                background: '#fff',
                padding: 4,
                border: '1px solid #ffe4d6',
                boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
              }}
            />
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.17em',
                color: '#c82904',
              }}
            >
              Famissio sur Facebook
            </span>
          </div>
          <h2
            style={{
              fontFamily: "'Playfair Display', serif",
              fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)',
              fontWeight: 700,
              color: '#1a1a1a',
              margin: '0 0 8px',
            }}
          >
            Les dernières nouvelles
          </h2>
          <p style={{ fontSize: 14, color: '#6b7280', maxWidth: 540, margin: '0 auto' }}>
            Réels en lecture directe, reportages et albums photos issus de notre page Facebook (actualisation automatique).
          </p>

          {/* Filtres */}
          <div
            role="tablist"
            aria-label="Filtrer les publications Facebook"
            style={{
              marginTop: 20,
              display: 'inline-flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: 8,
              background: '#fff',
              padding: 5,
              borderRadius: 24,
              border: '1px solid #e5e7eb',
              boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectFilter(tab.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 999,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 700,
                    background: active ? '#c82904' : 'transparent',
                    color: active ? '#fff' : '#4b5563',
                    transition: 'all 0.2s',
                  }}
                >
                  <Icon size={14} />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Grille de cartes */}
        <div className="fb-grid">
          {displayedPosts.map((post) => (
            <FbPostCard key={post.id} post={post} onOpenLightbox={setLightbox} />
          ))}
        </div>

        {/* Boutons bas de section */}
        <div
          style={{
            marginTop: 32,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
          }}
        >
          {hasMore && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_STEP)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                borderRadius: 999,
                background: '#fff',
                border: '1px solid #e5e7eb',
                padding: '9px 20px',
                fontSize: 13,
                fontWeight: 600,
                color: '#374151',
                cursor: 'pointer',
                boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
                transition: 'all 0.2s',
              }}
            >
              Voir plus ({filteredPosts.length - visibleCount})
              <ChevronDown size={15} />
            </button>
          )}

          {isExpanded && (
            <button
              type="button"
              onClick={() => setVisibleCount(INITIAL_COUNT)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                borderRadius: 999,
                background: '#fff',
                border: '1px solid #e5e7eb',
                padding: '9px 20px',
                fontSize: 13,
                fontWeight: 600,
                color: '#374151',
                cursor: 'pointer',
                boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
              }}
            >
              Afficher moins
              <ChevronUp size={15} />
            </button>
          )}

          <a
            href={FACEBOOK_PAGE.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              borderRadius: 999,
              background: '#1877f2',
              padding: '9px 20px',
              fontSize: 13,
              fontWeight: 600,
              color: '#fff',
              textDecoration: 'none',
              boxShadow: '0 2px 8px rgba(24,119,242,0.28)',
              transition: 'background 0.2s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#1558b0';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = '#1877f2';
            }}
          >
            <Facebook size={15} />
            Suivre Famissio sur Facebook
          </a>
        </div>
      </div>

      {/* Visionneuse photo plein écran */}
      {lightbox && (
        <Lightbox
          images={lightbox.images}
          startIndex={lightbox.index}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}
    </section>
  );
}
