"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HomepageVideoStory } from "@/lib/video-stories";
import "./stories-in-motion.css";

type Story = HomepageVideoStory;

function youtubeId(url: string) {
  try {
    const u = new URL(url);
    if (["youtu.be", "www.youtu.be"].includes(u.hostname)) return u.pathname.split("/")[1] || null;
    if (["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(u.hostname)) return u.searchParams.get("v") || u.pathname.match(/\/(?:shorts|embed|live)\/([^/]+)/)?.[1] || null;
  } catch { /* not a URL */ }
  return null;
}
function instagramEmbed(url: string) {
  try {
    const u = new URL(url);
    if (!["instagram.com", "www.instagram.com"].includes(u.hostname)) return null;
    const m = u.pathname.match(/^\/(reel|p|tv)\/([\w-]+)/);
    return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/` : null;
  } catch { /* not a URL */ }
  return null;
}
export default function StoriesInMotion({
  stories,
  desktopVideosEnabled,
  mobileVideosEnabled,
}: {
  stories: Story[];
  desktopVideosEnabled: boolean;
  mobileVideosEnabled: boolean;
}) {
  const repeat = stories.length > 1 ? 3 : 1;
  const reelList = Array.from(
    { length: repeat },
    (_, copy) => stories.map((story, index) => ({
      story,
      index,
      key: `${copy}-${story.id}`,
    }))
  ).flat();

  const rail = useRef<HTMLDivElement>(null);
  const frame = useRef<number>(0);
  const last = useRef<number>(0);
  const manualPause = useRef(false);
  const activeRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [nearViewport, setNearViewport] = useState(false);
  const [visible, setVisible] = useState(false);
  const [limitedConnection, setLimitedConnection] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [active, setActive] = useState(0);
  const [activeCopy, setActiveCopy] = useState(
    stories.length > 1 ? 1 : 0
  );
  const interactionUntil = useRef(0);
  const [soundId, setSoundId] = useState<string | null>(null);
  const [youtubeSound, setYoutubeSound] = useState<string | null>(null);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [videoRetries, setVideoRetries] = useState<Record<string, number>>({});
  const retriedStories = useRef(new Set<string>());
  const [motion, setMotion] = useState(true);
  // Start in mobile-safe mode until the browser reports its real viewport.
  // This prevents video sources loading before the device setting is known.
  const [isMobile, setIsMobile] = useState(true);
  const deviceVideosEnabled = isMobile
    ? mobileVideosEnabled
    : desktopVideosEnabled;

  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean; effectiveType?: string } }).connection;
    const update = () => setLimitedConnection(Boolean(connection?.saveData || /^(slow-2g|2g)$/.test(connection?.effectiveType || "")));
    update();
    connection?.addEventListener("change", update);
    return () => connection?.removeEventListener("change", update);
  }, []);

  // Preload unique story videos in small background batches.
  useEffect(() => {
    if (!nearViewport || limitedConnection || isMobile || !stories.length) return;

    const controller = new AbortController();
    const urls = [...new Set(stories
      .map(story => isMobile && story.mobileMp4 ? story.mobileMp4 : story.mp4)
      .filter(url => url && /^\//.test(url) && !url.startsWith("//"))
    )];

    let cancelled = false;
    const preload = async () => {
      let cursor = 0;
      const worker = async () => {
        while (!cancelled && cursor < urls.length) {
          const url = urls[cursor++];
          try {
            const response = await fetch(url, {
              cache: "force-cache",
              signal: controller.signal,
            });
            if (!response.ok || !response.body) continue;
            const reader = response.body.getReader();
            try {
              while (!cancelled) {
                const { done } = await reader.read();
                if (done) break;
              }
            } finally {
              reader.releaseLock();
            }
          } catch {
            if (controller.signal.aborted) return;
          }
        }
      };
      await Promise.all([worker(), worker()]);
    };

    void preload();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [nearViewport, limitedConnection, stories, isMobile]);

  const count = stories.length;
  const jumpTo = useCallback((index: number, smooth = true) => {
    const el = rail.current;
    if (!el || !count) return;
    const target = el.querySelectorAll<HTMLElement>(".sim4-card")[
      (count > 1 ? count : 0) + ((index % count) + count) % count
    ];
    if (!target) return;
    el.scrollTo({ left: target.offsetLeft - (el.clientWidth - target.offsetWidth) / 2, behavior: smooth && !reduced ? "smooth" : "instant" });
  }, [count, reduced]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const el = rail.current;
    if (!el || count < 2) return;
    const cards = el.querySelectorAll<HTMLElement>(".sim4-card");
    const first = cards[count];
    if (first) el.scrollLeft = first.offsetLeft - (el.clientWidth - first.offsetWidth) / 2;
  }, [count]);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const nearObserver = new IntersectionObserver(([entry]) => setNearViewport(entry.isIntersecting), { rootMargin: "500px 0px" });
    const visibleObserver = new IntersectionObserver(([entry]) => {
      const nextVisible = entry.isIntersecting;
      setVisible(nextVisible);
      if (!nextVisible) {
        setSoundId(null);
        setYoutubeSound(null);
      }
    }, { threshold: 0.08 });
    nearObserver.observe(el);
    visibleObserver.observe(el);
    return () => { nearObserver.disconnect(); visibleObserver.disconnect(); };
  }, []);
  // Keep the rail in its middle duplicate, avoiding layout jumps or repeated scroll feedback.
  useEffect(() => {
    const el = rail.current;
    if (!el || count < 2) return;
    const sync = () => {
      const cards = el.querySelectorAll<HTMLElement>(".sim4-card");
      const first = cards[count], next = cards[count * 2];
      if (!first || !next) return;
      const cycle = next.offsetLeft - first.offsetLeft;
      if (cycle <= 0) return;
      const center = el.scrollLeft + el.clientWidth / 2;
      let nearest = count, distance = Infinity;
      cards.forEach((card, i) => {
        const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
        if (d < distance) { distance = d; nearest = i; }
      });
      const nextActive = nearest % count;
      const nextCopy = Math.floor(nearest / count);

      if (activeRef.current !== nextActive) {
        activeRef.current = nextActive;
        setActive(nextActive);
      }

      setActiveCopy(previous =>
        previous === nextCopy ? previous : nextCopy
      );
    };
    el.addEventListener("scroll", sync, { passive: true });
    return () => el.removeEventListener("scroll", sync);
  }, [count]);
  useEffect(() => {
    const el = rail.current;
    if (!el || count < 2 || !visible || reduced || paused || !motion || soundId || isMobile || youtubeSound || hovered) return;
    last.current = 0;
    const tick = (time: number) => {
      if (last.current) {
        const dt = Math.min(50, time - last.current);
        const cards = el.querySelectorAll<HTMLElement>(".sim4-card");
        const middle = cards[count], following = cards[count * 2];
        if (middle && following) {
          const cycle = following.offsetLeft - middle.offsetLeft;
          if (cycle > 0 && el.scrollLeft >= following.offsetLeft - (el.clientWidth - middle.offsetWidth) / 2) {
            el.scrollLeft -= cycle;
          }
        }
        el.scrollLeft += dt * .16; // 65px/sec: visible but relaxed continuous movement
      }
      last.current = time;
      frame.current = window.requestAnimationFrame(tick);
    };
    frame.current = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame.current);
  }, [count, visible, reduced, paused, motion, soundId, isMobile, youtubeSound, hovered]);
  useEffect(() => {
    const el = rail.current;
    if (!el) return;

    const videos = Array.from(
      el.querySelectorAll<HTMLVideoElement>("video[data-story]")
    );

    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const video = entry.target as HTMLVideoElement;
        const card = video.closest(".sim4-card");
        const isActive = card?.classList.contains("is-active") === true;

        video.muted = !isActive || soundId !== video.dataset.story;

        if (visible && entry.isIntersecting && !reduced && isActive) {
          void video.play().catch(() => {
            // Browser autoplay policies may prevent playback; the poster remains visible.
          });
        } else {
          video.pause();
        }
      });
    }, {
      root: el,
      threshold: 0.15
    });

    videos.forEach(video => observer.observe(video));

    return () => {
      observer.disconnect();
    };
  }, [active, activeCopy, soundId, visible, reduced, stories]);

  // STEP 848C: Mobile automatic slide navigation.
  useEffect(() => {
    if (
      !isMobile || count < 2 || !visible ||
      reduced || paused || soundId || youtubeSound
    ) return;

    const timer = window.setInterval(() => {
      if (
        manualPause.current ||
        Date.now() < interactionUntil.current ||
        document.visibilityState !== "visible"
      ) return;

      jumpTo(activeRef.current + 1);
    }, 6500);

    return () => window.clearInterval(timer);
  }, [
    isMobile, count, visible, reduced,
    paused, soundId, youtubeSound, jumpTo
  ]);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;

    el.querySelectorAll<HTMLVideoElement>("video[data-story]").forEach(video => {
      const focused =
        video.closest(".sim4-card")?.classList.contains("is-active") === true;

      video.muted =
        !visible || !focused || soundId !== video.dataset.story;

      if (!visible || !focused) video.pause();
    });
  }, [active, activeCopy, soundId, visible]);

  if (!count || !deviceVideosEnabled) return null;
  return (
    <section className="sim4-section" id="stories-in-motion" aria-label="Kalamkari video stories">
      <div className="sim4-heading"><span className="sim4-eyebrow">✦ THE SRIKALAHASTI EDIT ✦</span><h2>Stories in <em>Motion.</em></h2><p>Crafted by hand. Told in motion.</p></div>
      <div className="sim4-stage" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={() => setHovered(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false); }}>
        <div className="sim4-rail" ref={rail} onPointerDown={event => {
            if (
              event.target instanceof Element &&
              event.target.closest("button, a")
            ) return;
            manualPause.current = true;
            interactionUntil.current = Date.now() + 8000;
            setSoundId(null);
            setMotion(false);
          }} onPointerUp={() => { if (manualPause.current) { manualPause.current = false; setMotion(true); } }} onPointerCancel={() => {
            manualPause.current = false;
            interactionUntil.current = Date.now() + 8000;
            setMotion(true);
          }}>
          {reelList.map(({ story, index, key }, i) => {
            const copy = Math.floor(i / count);
            const yt = youtubeId(story.youtubeUrl || "");
            const ig = instagramEmbed(story.instagramUrl || "");
            const pinterest = story.pinterestUrl || "";
            const externalUrl = yt
              ? story.youtubeUrl
              : ig
                ? story.instagramUrl
                : pinterest || undefined;
            const focused = index === active && copy === activeCopy;
            const nearby =
              Math.abs(i - (activeCopy * count + active)) <= 4;
            const videoSource = isMobile && story.mobileMp4
              ? story.mobileMp4
              : story.mp4;
            const shouldLoadVideo =
              deviceVideosEnabled &&
              !failed[story.id] &&
              (
                focused ||
                (
                  !isMobile &&
                  (nearViewport || visible) &&
                  nearby
                )
              );
            const source = videoSource && shouldLoadVideo;
            const retry = videoRetries[story.id] || 0;
            const playbackSource = videoSource && retry
              ? `${videoSource}${videoSource.includes("?") ? "&" : "?"}skv-retry=${retry}`
              : videoSource;
            return <article key={key} className={`sim4-card ${focused ? "is-active" : ""}`} data-copy={copy} aria-label={story.title}>
              <div className="sim4-frame">
                {source && !story.poster && (
                  <div className="sim4-mobile-fallback"
                    aria-hidden="true">
                    <span>✦</span>
                    <small>THE SRIKALAHASTI EDIT</small>
                  </div>
                )}
                {source ? (
                  <video
                    key={`${story.id}-${playbackSource}`}
                    data-story={story.id}
                    onCanPlay={event => {
                      event.currentTarget.dataset.ready = "true";
                    }}
                    src={playbackSource}
                    poster={story.poster || undefined}
                    playsInline
                    autoPlay={visible && focused && !reduced}
                    loop
                    muted={!focused || soundId !== story.id}
                    preload={
                      visible && (focused || nearby)
                        ? "auto"
                        : "metadata"
                    }
                    onLoadedData={event => {
                      event.currentTarget.dataset.ready = "true";
                      if (focused && visible && !reduced) {
                        const video = event.currentTarget;
                        video.muted = soundId !== story.id;

                        void video.play().catch(() => {
                          // Autoplay may be blocked; the optimized poster stays visible.
                        });
                      }
                    }}
                    onError={() => {
                      if (focused) {
                        if (!retriedStories.current.has(story.id)) {
                          retriedStories.current.add(story.id);
                          setVideoRetries(previous => ({ ...previous, [story.id]: 1 }));
                        } else {
                          setFailed(previous => ({ ...previous, [story.id]: true }));
                        }
                      }
                    }}
                  />
                ) : deviceVideosEnabled && yt && focused && visible ? <iframe title={story.title} src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${yt}&enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`} allow="autoplay; encrypted-media; picture-in-picture" loading="lazy" referrerPolicy="strict-origin-when-cross-origin" /> : deviceVideosEnabled && ig && focused && visible ? <iframe title={story.title} src={ig} loading="lazy" allow="encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" /> : <div className="sim4-cover" style={story.poster ? { backgroundImage: `url(${story.poster})` } : undefined}><span className="sim4-flower">✦</span><span>THE ART OF<br/>KALAMKARI</span></div>}

                {yt && !source && focused && visible && (
                  <button
                    type="button"
                    className="sim4-sound"
                    aria-label={youtubeSound === key ? "Mute YouTube video" : "Unmute YouTube video"}
                    onClick={() => {
                      const card = rail.current?.querySelectorAll(".sim4-card")[i];
                      const iframe = card?.querySelector("iframe");

                      if (!iframe?.contentWindow) return;

                      const enable = youtubeSound !== key;

                      iframe.contentWindow.postMessage(
                        JSON.stringify({
                          event: "command",
                          func: enable ? "unMute" : "mute",
                          args: []
                        }),
                        "https://www.youtube-nocookie.com"
                      );

                      setYoutubeSound(enable ? key : null);
                    }}
                  >
                    {youtubeSound === key ? "♪" : "♫̸"}
                  </button>
                )}
                
                
                {source && <button type="button" className="sim4-sound sk-story-sound-control" onClick={() => {
                  const el = rail.current;
                  const target = el?.querySelectorAll(".sim4-card")[i]?.querySelector<HTMLVideoElement>("video[data-story]");
                  if (!target) return;
                  if (!focused) {
                    setSoundId(null);
                    el?.querySelectorAll<HTMLVideoElement>("video[data-story]").forEach(video => {
                      video.muted = true;
                    });
                    jumpTo(index);
                    return;
                  }

                  const enable = soundId !== story.id;

                  el?.querySelectorAll<HTMLVideoElement>("video[data-story]").forEach(video => {
                    video.muted = true;
                  });

                  target.muted = !enable;
                  setSoundId(enable ? story.id : null);

                  if (enable) {
                    void target.play().catch(() => {
                      target.muted = true;
                      setSoundId(null);
                    });
                  }
                }} aria-label={
          soundId === story.id && focused
            ? "Mute video"
            : "Unmute video"
        }
        aria-pressed={soundId === story.id && focused}>{soundId === story.id && focused ? (
      <svg viewBox="0 0 24 24" width="20" height="20"
        fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" focusable="false">
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        <path d="M15 9a4 4 0 0 1 0 6" />
        <path d="M18 6a8 8 0 0 1 0 12" />
      </svg>
    ) : (
      <svg viewBox="0 0 24 24" width="20" height="20"
        fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" focusable="false">
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        <path d="m16 9 6 6m0-6-6 6" />
      </svg>
    )}</button>}
                {focused && externalUrl && !source && (
                  <a
                    className="sim4-external"
                    href={externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Watch reel ↗
                  </a>
                )}
                <div className="sim4-overlay"><span>THE SRIKALAHASTI EDIT</span><strong>{story.title}</strong></div>
              </div>
            </article>;
          })}
        </div>
      </div>
      <div className="sim4-footer"><div className="sim4-current"><span>NOW PLAYING · {String(active + 1).padStart(2,"0")} / {String(count).padStart(2,"0")}</span><strong>{stories[active]?.title}</strong></div><div className="sim4-progress" aria-label="Select a story">{stories.map((story, i) => <button key={story.id} type="button" className={i === active ? "is-active" : ""} aria-label={`Show ${story.title}`} onClick={() => jumpTo(i)} />)}</div><div className="sim4-controls"><button type="button" onClick={() => jumpTo(active - 1)} aria-label="Previous reel">←</button><button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? "Resume scrolling" : "Pause scrolling"}>{paused ? "▶" : "Ⅱ"}</button><button type="button" onClick={() => jumpTo(active + 1)} aria-label="Next reel">→</button></div></div>
    </section>
  );
}
