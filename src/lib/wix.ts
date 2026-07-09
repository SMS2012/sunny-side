import { items } from "@wix/data";
import { productsV3, readOnlyVariantsV3 } from "@wix/stores";
import { media } from "@wix/sdk";

export const STORES_APP_ID = "215238eb-22a5-4c36-9e7b-e7c08025e04e";
export const CITIES_COLLECTION = "Cities";

export type Spot = {
  name: string;
  neighborhood: string;
  hook?: string;      // legacy short line (premium spots)
  order?: string;     // "what to order"
  blurb?: string;     // editorial 2–3 sentences
  vibe?: string;      // vibe tag
  bestTime?: string;  // best-time tag
  image?: string;
  lat?: number;       // persisted geocode (morning-crawl map)
  lng?: number;
};
export type City = {
  _id: string;
  name: string;
  country: string;
  slug: string;
  intro: string;
  heroImage?: string;
  freeSpots: Spot[];
  premiumTeaser: string;
  premiumSpots: Spot[];
  crawlRoute: string;
  tips: string[];
  order: number;
};

/** Resolve + scale a Wix image reference to an optimized URL (serves AVIF/WebP via enc_auto). */
export function imgSrc(v: unknown, w = 900, h = 600): string {
  if (!v) return "";
  const val = typeof v === "string" ? v : ((v as any)?.url ?? (v as any)?.image ?? "");
  if (typeof val !== "string" || !val) return "";
  // Already a Wix media identifier → scale directly.
  if (val.startsWith("wix:image://")) {
    try { return media.getScaledToFillImageUrl(val, w, h, {}); } catch { return val; }
  }
  // Absolute Wix media URL (what site-media import stores) → scale via the SDK
  // by reconstructing the wix:image:// id, so we serve a compressed, sized image
  // instead of the multi-MB original PNG.
  const m = val.match(/static\.wixstatic\.com\/media\/([^/?#]+)/);
  if (m && !val.includes("/v1/")) {
    const id = m[1];
    try { return media.getScaledToFillImageUrl(`wix:image://v1/${id}/${id}`, w, h, {}); } catch { return val; }
  }
  return val; // some other absolute URL — pass through
}

/** OBJECT fields come back as objects; be defensive about strings / shapes. */
function readSpots(v: unknown): Spot[] {
  if (!v) return [];
  let obj: any = v;
  if (typeof v === "string") {
    try { obj = JSON.parse(v); } catch { return []; }
  }
  const arr = Array.isArray(obj) ? obj : obj?.items;
  return Array.isArray(arr) ? (arr as Spot[]) : [];
}

function normalizeCity(item: any): City {
  return {
    _id: item._id,
    name: item.name ?? "",
    country: item.country ?? "",
    slug: item.slug ?? "",
    intro: item.intro ?? "",
    heroImage: item.heroImage ?? "",
    freeSpots: readSpots(item.freeSpots),
    premiumTeaser: item.premiumTeaser ?? "",
    premiumSpots: readSpots(item.premiumSpots),
    crawlRoute: item.crawlRoute ?? "",
    tips: Array.isArray(item.tips) ? item.tips : [],
    order: typeof item.order === "number" ? item.order : 999,
  };
}

/** All cities, ordered. Never throws — returns [] on error (SSR guard). */
export async function getCities(): Promise<City[]> {
  try {
    const { items: rows } = await items.query(CITIES_COLLECTION).ascending("order").limit(50).find();
    return rows.map(normalizeCity);
  } catch (e) {
    console.error("getCities failed", e);
    return [];
  }
}

/** One city by slug. Null if not found / error. */
export async function getCityBySlug(slug: string): Promise<City | null> {
  try {
    const { items: rows } = await items.query(CITIES_COLLECTION).eq("slug", slug).limit(1).find();
    if (!rows.length) return null;
    return normalizeCity(rows[0]);
  } catch (e) {
    console.error("getCityBySlug failed", e);
    return null;
  }
}

export type PassProduct = {
  _id: string;
  name: string;
  slug: string;
  amount: string;      // e.g. "9.00"
  currency: string;    // e.g. "EUR"
  formatted: string;   // e.g. "€9" — matches the checkout currency exactly
  plainDescription: string;
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$", EUR: "€", GBP: "£", ILS: "₪", PLN: "zł", UAH: "₴", BRL: "R$", CAD: "$", AUD: "$",
};

/** Format an amount in the store's real currency (so marketing == checkout). */
export function formatPrice(amount: string, currency: string): string {
  const num = Number(amount);
  const sym = CURRENCY_SYMBOLS[currency] || "";
  const body = Number.isFinite(num) ? (num % 1 === 0 ? String(num) : num.toFixed(2)) : amount;
  if (sym === "zł") return `${body} zł`;
  return sym ? `${sym}${body}` : `${body} ${currency}`;
}

/** The single All-Access Pass digital product, discovered live. Null on error. */
export async function getPass(): Promise<PassProduct | null> {
  try {
    const { items: products } = await productsV3.queryProducts().limit(5).find();
    if (!products.length) return null;
    let p: any =
      products.find((x: any) => (x.slug || "").includes("all-access")) ||
      products.find((x: any) => /pass/i.test(x.name || "")) ||
      products[0];
    const amount: string = p?.actualPriceRange?.minValue?.amount ?? "9.00";
    // Currency only comes back with the CURRENCY fieldset (omitted here to keep the
    // request fast); the store is configured in EUR, so default to it.
    const currency: string = p?.currency || "EUR";
    return {
      _id: p._id,
      name: p.name ?? "All-Access Pass",
      slug: p.slug ?? "all-access-pass",
      amount,
      currency,
      formatted: formatPrice(amount, currency),
      plainDescription: p.plainDescription ?? "",
    };
  } catch (e) {
    console.error("getPass failed", e);
    return null;
  }
}

/** Resolve the mandatory variantId for the Pass product. */
export async function getPassVariantId(productId: string): Promise<string | null> {
  try {
    const { items: variants } = await readOnlyVariantsV3
      .queryVariants()
      .eq("productData.productId", productId)
      .find();
    const v: any = variants[0];
    if (!v) return null;
    return v.variantId ?? v._id ?? null;
  } catch (e) {
    console.error("getPassVariantId failed", e);
    return null;
  }
}
