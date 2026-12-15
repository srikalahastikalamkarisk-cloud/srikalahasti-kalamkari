"use client";

import { useEffect, useState } from "react";
import { X, ChevronLeft, ChevronRight, Play } from "lucide-react";
import type { HomepageOurGalleryItem } from "@/lib/our-gallery";
import "./our-gallery-page.css";

export default function OurGalleryPage({ items }: { items: HomepageOurGalleryItem[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const current = selected === null ? null : items[selected];

  function move(step: number) {
    if (selected === null || !items.length) return;
    setSelected((selected + step + items.length) % items.length);
  }

  useEffect(() => {
    if (selected === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
      if (event.key === "ArrowLeft") move(-1);
      if (event.key === "ArrowRight") move(1);
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [selected, items.length]);

  return (
    <main className="sk-gallery-page-page">
      <header className="sk-gallery-page-hero">
        <span className="sk-gallery-page-kicker">THE ART OF SRIKALAHASTI</span>
        <h1>Our Gallery</h1>
        <p>A visual journey through handcrafted heritage, timeless artistry and beautiful moments.</p>
        <div className="sk-gallery-page-hero-rule"><span /></div>
      </header>

      <section className="sk-gallery-page-content">
        <div className="sk-gallery-page-section-heading">
          <div>
            <h2>Our Gallery</h2>
            <p>Explore our Kalamkari collections, creative shoots and handcrafted heritage.</p>
          </div>
          <span className="sk-gallery-page-total">{items.length} {items.length === 1 ? "piece" : "pieces"}</span>
        </div>

        {items.length > 0 ? (
          <div className="sk-gallery-page-grid">
            {items.map((item, index) => (
              <button
                type="button"
                className="sk-gallery-page-card"
                key={item.id}
                onClick={() => setSelected(index)}
                aria-label={`Open ${item.title || "gallery media"}`}
              >
                <span className="sk-gallery-page-media">
                  {item.mediaType === "video" ? (
                    <>
                      <video
                        src={item.mediaUrl}
                        poster={item.posterImage}
                        preload="metadata"
                        muted
                        playsInline
                      />
                      <span className="sk-gallery-page-video-mark"><Play size={20} fill="currentColor" /></span>
                    </>
                  ) : (
                    <img src={item.mediaUrl} alt={item.title || "Srikalahasti Kalamkari"} loading="lazy" />
                  )}
                </span>
                {(item.title || item.description) && (
                  <span className="sk-gallery-page-caption">
                    {item.title && <strong>{item.title}</strong>}
                    {item.description && <small>{item.description}</small>}
                  </span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <div className="sk-gallery-page-empty">
            <span className="sk-gallery-page-empty-symbol">✳</span>
            <h3>Beautiful stories are coming soon.</h3>
            <p>Our latest photos and videos will be displayed here.</p>
          </div>
        )}
      </section>

      {current && (
        <div
          className="sk-gallery-page-viewer"
          role="dialog"
          aria-modal="true"
          aria-label={current.title || "Gallery viewer"}
          onClick={() => setSelected(null)}
        >
          <button className="sk-gallery-page-close" type="button" aria-label="Close viewer"
            onClick={() => setSelected(null)}><X size={25} /></button>

          {items.length > 1 && (
            <>
              <button className="sk-gallery-page-prev" type="button" aria-label="Previous"
                onClick={event => { event.stopPropagation(); move(-1); }}>
                <ChevronLeft size={30} />
              </button>
              <button className="sk-gallery-page-next" type="button" aria-label="Next"
                onClick={event => { event.stopPropagation(); move(1); }}>
                <ChevronRight size={30} />
              </button>
            </>
          )}

          <div className="sk-gallery-page-viewer-content" onClick={event => event.stopPropagation()}>
            {current.mediaType === "video" ? (
              <video key={current.id} src={current.mediaUrl} poster={current.posterImage}
                controls autoPlay playsInline />
            ) : (
              <img src={current.mediaUrl} alt={current.title || "Gallery image"} />
            )}
            {(current.title || current.description) && (
              <div className="sk-gallery-page-viewer-caption">
                {current.title && <strong>{current.title}</strong>}
                {current.description && <p>{current.description}</p>}
              </div>
            )}
            <span className="sk-gallery-page-viewer-count">{selected! + 1} / {items.length}</span>
          </div>
        </div>
      )}
    </main>
  );
}
