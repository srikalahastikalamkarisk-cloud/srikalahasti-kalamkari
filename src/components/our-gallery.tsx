import type { HomepageOurGalleryItem } from "@/lib/our-gallery";
import "./our-gallery.css";

export default function OurGallery({ items }: { items: HomepageOurGalleryItem[] }) {
  if (!items.length) return null;

  return (
    <section className="our-gallery-section" id="our-gallery">
      <div className="our-gallery-heading">
        <span>OUR CREATIVE WORLD</span>
        <h2>Our Gallery</h2>
        <p>A glimpse into the beauty, artistry and stories of Kalamkari.</p>
      </div>

      <div className="our-gallery-grid">
        {items.map(item => (
          <article className="our-gallery-card" key={item.id}>
            <div className="our-gallery-media">
              {item.mediaType === "video" ? (
                <video
                  src={item.mediaUrl}
                  poster={item.posterImage}
                  controls
                  playsInline
                  preload="none"
                  aria-label={item.title}
                />
              ) : (
                <img
                  src={item.mediaUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                />
              )}
              <span className="our-gallery-category">{item.category}</span>
            </div>
            <div className="our-gallery-caption">
              <h3>{item.title}</h3>
              {item.description && <p>{item.description}</p>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
