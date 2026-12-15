import Image from "next/image";
import Link from "next/link";
import StorefrontHeader from "@/components/storefront-header";
import PremiumFooter from "@/components/premium-footer";
import { prisma } from "@/lib/prisma";
import "@/components/shop-catalog.css";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const categories = await prisma.category.findMany({
    where: { isActive: true, parentId: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      slug: true,
      image: true,
    },
  });

  return (
    <>
      <StorefrontHeader />
      <main id="main-content" className="sk-store-theme">
        <div className="skshop">
          <div className="skshop-intro">
            <div className="skshop-container">
              <div className="skshop-breadcrumb">
                <Link href="/">Home</Link>
                <span>›</span>
                <span>Categories</span>
              </div>
              <div className="skshop-intro-row">
                <div>
                  <span className="skshop-eyebrow">✦ THE SRIKALAHASTI EDIT ✦</span>
                  <h1>Explore <em>Categories.</em></h1>
                  <p>Discover handcrafted collections rooted in timeless artistry.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="skshop-container">
            <section className="skshop-collection-browser" aria-label="All product categories">
              <div className="skshop-collection-heading">
                <span className="skshop-eyebrow">DISCOVER OUR COLLECTIONS</span>
                <h2>Shop by <em>Category</em></h2>
                <p>Choose a category to explore its collections.</p>
              </div>

              <div className="skshop-collection-grid">
                {categories.map((category) => (
                  <Link
                    key={category.id}
                    href={`/${encodeURIComponent(category.slug)}`}
                    className="skshop-collection-card"
                  >
                    <div className="skshop-collection-image">
                      {category.image ? (
                        <Image
                          src={category.image}
                          alt={category.name}
                          fill
                          sizes="(max-width: 640px) 48vw, (max-width: 1024px) 33vw, 25vw"
                          unoptimized
                          loading="lazy"
                          style={{ objectFit: "cover" }}
                        />
                      ) : (
                        <div className="skshop-collection-placeholder">
                          <span>✦</span>
                          <span>SRIKALAHASTI KALAMKARI</span>
                        </div>
                      )}
                    </div>
                    <div className="skshop-collection-info">
                      <h3>{category.name}</h3>
                      <span className="skshop-collection-cta">
                        Explore Collection →
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
      <PremiumFooter />
    </>
  );
}
