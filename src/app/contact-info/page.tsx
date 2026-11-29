import type { Metadata } from "next";
import PolicyShell from "@/components/policy-shell";
import { getPublicStoreSettings } from "@/lib/public-store-settings";
import { defaultContactConfiguration } from "@/lib/contact-configuration";
import { footerData } from "@/data/footer-data";

export const metadata: Metadata = {
  title: "Store & Contact Information | Srikalahasti Kalamkari",
  description: "Find our store locations, opening hours, phone numbers and email.",
  alternates: {
    canonical: "https://srikalahastikalamkari.in/contact-info"
  }
};

export const dynamic = "force-dynamic";

export default async function Page() {
  const settings = await getPublicStoreSettings();
  const configuration = settings?.contactConfiguration ??
    defaultContactConfiguration(settings);

  const email = settings?.contactEmail || footerData.email;
  const phone = settings?.contactPhone || footerData.phone;
  const whatsapp = settings?.whatsappNumber?.replace(/\D/g, "");
  const whatsappUrl = whatsapp
    ? `https://wa.me/${whatsapp}` : footerData.whatsapp;

  const tel = (number: string) =>
    `tel:${number.replace(/[^+\d]/g, "")}`;

  return (
    <PolicyShell eyebrow="Reach Us" title="Store & Contact Information">
      <h2>WhatsApp</h2>
      <p>
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
          Chat on WhatsApp
        </a>
      </p>

      <h2>Contact Numbers</h2>
      {[...new Set([phone, ...configuration.phones])].map(number => (
        <p key={number}><a href={tel(number)}>{number}</a></p>
      ))}

      {configuration.stores.filter(store => store.visible).map(store => (
        <section key={store.id}>
          <h2>{store.name}</h2>
          <p>{store.address}</p>

          {[...new Set(store.phones)].map(number => (
            <p key={number}><a href={tel(number)}>{number}</a></p>
          ))}

          {store.hours && <p>{store.hours}</p>}

          {store.map && (
            <p>
              <a href={store.map} target="_blank" rel="noopener noreferrer">
                View on Google Maps
              </a>
            </p>
          )}
        </section>
      ))}

      {configuration.hours && (
        <>
          <h2>Opening Hours</h2>
          <p>{configuration.hours}</p>
        </>
      )}

      <h2>Email & Business Details</h2>
      <p><a href={`mailto:${email}`}>{email}</a></p>

      {configuration.showGstin && configuration.gstin && (
        <p>GSTIN: {configuration.gstin}</p>
      )}

      {configuration.showGi && configuration.gi && (
        <p>GI Details: {configuration.gi}</p>
      )}

      <h2>Social Media</h2>
      {configuration.socials.filter(social =>
        social.visible && social.url
      ).map(social => (
        <p key={social.id}>
          <a href={social.url} target="_blank" rel="noopener noreferrer">
            {social.name}
          </a>
        </p>
      ))}
    </PolicyShell>
  );
}
