"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HomepageVideoStory } from "@/lib/video-stories";
import "./stories-in-motion.css";

type Story = HomepageVideoStory;
type RailItem = { story: Story; index: number; copy: number; key: string };

function externalStoryUrl(story: Story): string | null {
  return story.youtubeUrl || story.instagramUrl || story.pinterestUrl || null;
}

export default function StoriesInMotion({ stories }: { stories: Story[] }) {
  const railRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);
  const activeRef = useRef(0);
  const [active, setActive] = useState(0);
  const [activeCopy, setActiveCopy] = useState(1);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [soundById, setSoundById] = useState<Record<string, boolean>>({});
  const [visible, setVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [failedPosters, setFailedPosters] = useState<Record<string, boolean>>({});
  const count = stories.length;

  const items = useMemo<RailItem[]>(() => {
    if (!count) return [];
    const copies = count > 1 ? 3 : 1;
    return Array.from({ length: copies }, (_, copy) =>
      stories.map((story, index) => ({ story, index, copy, key: `${copy}-${story.id}` }))
    ).flat();
  }, [stories, count]);

  const centerStory = useCallback(() => {
    const rail = railRef.current;
    if (!rail || !count) return;
    const cards = Array.from(rail.querySelectorAll<HTMLElement>(".sim4-card"));
    const center = rail.scrollLeft + rail.clientWidth / 2;
    let closest = 0;
    let distance = Number.POSITIVE_INFINITY;
    cards.forEach((card, index) => {
      const nextDistance = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
      if (nextDistance < distance) { distance = nextDistance; closest = index; }
    });
    const nextIndex = closest % count;
    if (activeRef.current !== nextIndex) {
      activeRef.current = nextIndex;
      setActive(nextIndex);
    }
    setActiveCopy(Math.floor(closest / count));
  }, [count]);

  const jumpTo = useCallback((index: number) => {
    const rail = railRef.current;
    if (!rail || !count) return;
    const normalized = ((index % count) + count) % count;
    const cards = rail.querySelectorAll<HTMLElement>(".sim4-card");
    const target = cards[count + normalized] || cards[normalized];
    if (!target) return;
    rail.scrollTo({
      left: target.offsetLeft - (rail.clientWidth - target.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [count]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "160px 0px", threshold: 0.05,
    });
    observer.observe(rail);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || count < 2) return;
    const positionMiddle = () => {
      const cards = rail.querySelectorAll<HTMLElement>(".sim4-card");
      const middle = cards[count];
      if (!middle) return;
      rail.scrollLeft = middle.offsetLeft - (rail.clientWidth - middle.offsetWidth) / 2;
      centerStory();
    };
    requestAnimationFrame(positionMiddle);
    window.addEventListener("resize", positionMiddle);
    return () => window.removeEventListener("resize", positionMiddle);
  }, [count, centerStory]);

  // A single RAF loop scrolls the rail continuously. Hover, drag and Pause stop it.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || count < 2 || !visible || paused || hovered || dragging || reducedMotion) return;
    lastFrameRef.current = 0;
    const tick = (time: number) => {
      if (lastFrameRef.current) {
        const delta = Math.min(40, time - lastFrameRef.current);
        rail.scrollLeft += delta * 0.085; // about 55 px/sec
        const cards = rail.querySelectorAll<HTMLElement>(".sim4-card");
        const firstMiddle = cards[count];
        const firstAfterMiddle = cards[count * 2];
        if (firstMiddle && firstAfterMiddle) {
          const cycleWidth = firstAfterMiddle.offsetLeft - firstMiddle.offsetLeft;
          const resetAt = firstMiddle.offsetLeft + cycleWidth;
          if (cycleWidth > 0 && rail.scrollLeft >= resetAt) rail.scrollLeft -= cycleWidth;
        }
      }
      lastFrameRef.current = time;
      frameRef.current = window.requestAnimationFrame(tick);
    };
    frameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [count, visible, paused, hovered, dragging, reducedMotion]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const onScroll = () => centerStory();
    rail.addEventListener("scroll", onScroll, { passive: true });
    return () => rail.removeEventListener("scroll", onScroll);
  }, [centerStory]);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;

    const railRect = rail.getBoundingClientRect();

    rail.querySelectorAll<HTMLVideoElement>("video[data-story]").forEach(video => {
      const rect = video.getBoundingClientRect();
      const cardVisible =
        visible &&
        rect.right > railRect.left &&
        rect.left < railRect.right &&
        rect.bottom > railRect.top &&
        rect.top < railRect.bottom;

      if (!cardVisible) {
        video.pause();
        video.muted = true;
      } else {
        video.muted = soundById[video.dataset.story || ""] !== true;
        void video.play().catch(() => undefined);
      }
    });
  }, [active, activeCopy, soundById, visible, stories]);

  if (!count) return null;

  return (
    <section className="sim4-section" id="stories-in-motion" aria-label="Kalamkari video stories">
      <div className="sim4-heading">
        <span className="sim4-eyebrow">✦ THE SRIKALAHASTI EDIT ✦</span>
        <h2>Stories in <em>Motion.</em></h2>
        <p>Crafted by hand. Told in motion.</p>
      </div>

      <div className="sim4-stage" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        <div
          className="sim4-rail"
          ref={railRef}
          onPointerDown={event => {
            if (event.target instanceof Element && event.target.closest("button,a")) return;
            setDragging(true);
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onPointerLeave={() => setDragging(false)}
        >
          {items.map(({ story, index, copy, key }) => {
            const focused = index === active && copy === activeCopy;
            const videoUrl = story.mp4;
            const externalUrl = externalStoryUrl(story);
            const posterFailed = failedPosters[story.id] === true;
            return (
              <article key={key} className={`sim4-card${focused ? " is-active" : ""}`} aria-label={story.title}>
                <div className="sim4-frame">
                  {story.poster && !posterFailed ? (
                    <img
                      className="sim4-poster"
                      src={story.poster}
                      alt={`${story.title} thumbnail`}
                      loading={index < 6 ? "eager" : "lazy"}
                      decoding="async"
                      onError={() => setFailedPosters(previous => ({ ...previous, [story.id]: true }))}
                    />
                  ) : (
                    <div className="sim4-cover sim4-cover-fallback" aria-label="Thumbnail unavailable">
                      <span className="sim4-flower">✦</span>
                      <span>THE ART OF<br />KALAMKARI</span>
                    </div>
                  )}

                  {videoUrl && visible && (
                    <video
                      key={`${story.id}-${copy}`}
                      data-story={story.id}
                      data-copy={copy}
                      src={videoUrl}
                      poster={story.poster || undefined}
                      playsInline
                      muted={soundById[story.id] !== true}
                      autoPlay
                      loop
                      preload="metadata"
                      controls={false}
                    />
                  )}
                  {videoUrl && (
                    <button
                      type="button"
                      className="sim4-sound sk-story-sound-control"
                      aria-label={soundById[story.id] ? "Turn sound off" : "Turn sound on"}
                      aria-pressed={soundById[story.id] === true}
                      onClick={() => {
                        setSoundById(previous => ({
                          ...previous,
                          [story.id]: !previous[story.id],
                        }));
                      }}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z" />
                        <path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v3m-4 0h8" />
                        {soundById[story.id] !== true && <path d="m4 4 16 16" />}
                      </svg>
                    </button>
                  )}

                  {focused && externalUrl && !videoUrl && (
                    <a className="sim4-external" href={externalUrl} target="_blank" rel="noopener noreferrer">Watch reel ↗</a>
                  )}

                  <div className="sim4-overlay">
                    <span>THE SRIKALAHASTI EDIT</span>
                    <strong>{story.title}</strong>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div className="sim4-footer">
        <div className="sim4-current">
          <span>NOW PLAYING · {String(active + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}</span>
          <strong>{stories[active]?.title}</strong>
        </div>
        <div className="sim4-progress" aria-label="Select a story">
          {stories.map((story, index) => (
            <button key={story.id} type="button" className={index === active ? "is-active" : ""} aria-label={`Show ${story.title}`} onClick={() => jumpTo(index)} />
          ))}
        </div>
        <div className="sim4-controls">
          <button type="button" onClick={() => jumpTo(active - 1)} aria-label="Previous story">←</button>
          <button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? "Resume scrolling" : "Pause scrolling"}>{paused ? "▶" : "Ⅱ"}</button>
          <button type="button" onClick={() => jumpTo(active + 1)} aria-label="Next story">→</button>
        </div>
      </div>
    </section>
  );
}
