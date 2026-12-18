// src/pages/google-merchant-feed.xml.ts
// 🛒 GOOGLE MERCHANT CENTER DYNAMIC PRODUCT FEED (2026 HEADLESS SPEC)
// Serves live RSS 2.0 / Google Base XML directly to Google Shopping & Free Listings

import type { APIRoute } from 'astro';
import { BRAND_CONFIG } from '../config/brand';
import { resolveDynamicProductEntity } from '../lib/product-entity-resolver';
import { SEA_BUCKTHORN_LABEL } from '../config/lab-reports.mjs';

const SB = SEA_BUCKTHORN_LABEL;
const NABL = 'NABL-accredited Lilaba Analytical Laboratories report LAL-NN-131125023: 62.39% protein, 290.89 mg/kg iron';
const MAKER = 'Manufactured by Spiru Swastha India Pvt Ltd, Surat (Manufacturer FSSAI 10723998000433). Marketed by Sujata Nutrilive Agrotech, Nashik (FSSAI Central License 11526999001381). Free delivery and cash on delivery across India.';
type FeedOverride = { title: string | ((variantTitle: string) => string); description: string; highlights: string[]; image?: string };
const count = (v: string) => (v.match(/\d+/) || [''])[0];
// Label-fact titles and descriptions for the money SKUs (Shopify bodies carry old copy). Title formula:
// head term, strength, pack size, brand.
const FEED_OVERRIDES: Record<string, FeedOverride> = {
  'sujata-spirulina-tablets': {
    title: (v) => `Spirulina Tablets 500 mg, ${count(v)} Tablets, Sujata Nutrilive`,
    description: `Sujata spirulina tablets: 500 mg spirulina in each tablet. ${NABL}. Label dose: 1 to 2 tablets twice a day with water. ${MAKER}`,
    highlights: ['500 mg spirulina per tablet', '62.39% protein, NABL report LAL-NN-131125023', 'Label dose: 1 to 2 tablets twice a day', 'FSSAI Central License 11526999001381'],
    // White-background pack shot in place of the AI-generated bottle image Shopify holds as featured image.
    image: '/products/sujata-spirulina-tablets-main-3d.jpg',
  },
  'sujata-spirulina-capsules': {
    title: (v) => `Spirulina Capsules 500 mg, ${count(v)} Veg Capsules, Sujata Nutrilive`,
    description: `Sujata spirulina capsules: 500 mg spirulina in each vegetarian capsule. ${NABL}. The manufacturer's batch CoA SJT-2026-B08 reports lead below 0.01 ppm (manufacturer document, not NABL). Label dose: 1 capsule twice a day. ${MAKER}`,
    highlights: ['500 mg spirulina per vegetarian capsule', '62.39% protein, NABL report LAL-NN-131125023', 'Label dose: 1 capsule twice a day', 'FSSAI Central License 11526999001381'],
  },
  'sujata-sea-buckthorn-capsules': {
    title: 'Sea Buckthorn Capsules 500 mg Extract, 60 Veg Capsules, Sujata Nutrilive',
    description: `Sujata Sea Buckthorn Capsules: 60 vegetarian capsules. ${SB.perCapsule}. Suggested use (label): ${SB.dose}. Serving size ${SB.servingSize}, ${SB.servingsPerContainer} servings per bottle. Per capsule (label): energy 4.3 kcal, total fat 0.47 g, omega-3 fatty acid 0.0701 g, omega-6 fatty acid 0.137 g, omega-9 fatty acid 0.0963 g, vitamin C 4.5 mg, vitamin E 0.35 mg, vitamin A 3.55 mcg, sugar 0 g. Best before ${SB.bestBefore}. Manufactured by ${SB.manufacturer} (Manufacturer FSSAI Lic. ${SB.manufacturerFssai}). Marketed by Sujata Nutrilive Agrotech, Nashik (FSSAI Central License ${SB.brandFssai}). Free delivery and cash on delivery across India.`,
    highlights: [
      '500 mg sea buckthorn extract per 0.5 g capsule',
      '60 vegetarian capsules: 30 days at 1 capsule twice a day',
      'Extract powder capsule, not an oil softgel',
      '0 g sugar per capsule (label)',
      `FSSAI Central License ${SB.brandFssai}`,
    ],
  },
  'sujata-spirulina-sea-buckthorn-combo': {
    title: (v) => `Spirulina Tablets + Sea Buckthorn Capsules Combo (${v}), Sujata Nutrilive`,
    description: `One bottle of Sujata spirulina tablets (500 mg each; ${NABL}) and one bottle of 60 Sujata sea buckthorn veg capsules (500 mg extract each). Label doses: spirulina 1 to 2 tablets twice a day; sea buckthorn 1 capsule twice a day after meals. ${MAKER}`,
    highlights: ['Spirulina tablets 500 mg + sea buckthorn capsules 500 mg extract', 'Spirulina: 62.39% protein, NABL report LAL-NN-131125023', 'FSSAI Central License 11526999001381'],
  },
  'sujata-spirulina-sea-buckthorn-combo-pack': {
    title: (v) => `Spirulina Capsules + Sea Buckthorn Capsules Combo, ${v.replace(/\s*\(.*\)\s*/, '')}, Sujata Nutrilive`,
    description: `Each month's supply: 60 Sujata spirulina veg capsules (500 mg each; ${NABL}) and 60 Sujata sea buckthorn veg capsules (500 mg extract each). Label doses: spirulina 1 capsule twice a day; sea buckthorn 1 capsule twice a day after meals. ${MAKER}`,
    highlights: ['Spirulina capsules 500 mg + sea buckthorn capsules 500 mg extract', 'Spirulina: 62.39% protein, NABL report LAL-NN-131125023', 'FSSAI Central License 11526999001381'],
  },
};
// Google product taxonomy by product line (cosmetics were filed under Vitamins & Supplements).
const TAXONOMY: Array<[RegExp, string]> = [
  [/soap|bath/i, 'Health & Beauty > Personal Care > Cosmetics > Bath & Body > Bar Soap'],
  [/shampoo/i, 'Health & Beauty > Personal Care > Hair Care > Shampoo & Conditioner'],
  [/hair-oil|hair oil/i, 'Health & Beauty > Personal Care > Hair Care'],
  [/facewash|face-wash/i, 'Health & Beauty > Personal Care > Cosmetics > Skin Care > Facial Cleansers'],
  [/facepack|face-pack/i, 'Health & Beauty > Personal Care > Cosmetics > Skin Care > Skin Care Masks & Peels'],
  [/cream/i, 'Health & Beauty > Personal Care > Cosmetics > Skin Care > Lotion & Moisturizer'],
];
const SUPPLEMENT_CATEGORY = 'Health & Beauty > Health Care > Fitness & Nutrition > Vitamins & Supplements';
import { scrubClaims } from '../lib/claims-guard';
import { isHiddenVariant } from '../lib/catalog';

export const prerender = false;

function escapeXml(unsafe: string): string {
  if (!unsafe) return '';
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<[^>]*>?/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeForGoogleCompliance(title: string, desc: string): { title: string; desc: string } {
  let cleanTitle = title;
  let cleanDesc = desc;

  // 1. Shilajit Compliance: Remove high-milligram dosage and hormonal triggers
  if (/shilajit/i.test(title)) {
    cleanTitle = cleanTitle.replace(/\(15,?000mg\s*-\s*/i, '(').replace(/15,?000mg/i, 'Gold Grade');
    cleanDesc = cleanDesc
      .replace(/15,?000mg\s*Equivalent\s*Strength/gi, 'Gold Grade Himalayan Extract')
      .replace(/Testosterone/gi, 'Cellular Vigor')
      .replace(/male reproductive vitality/gi, 'overall endurance and vitality')
      .replace(/reproductive/gi, 'physical');
  }

  // 2. Vitamin B12 Compliance: Remove disease cure / prevention claims (e.g. anemia)
  if (/b12|vitamin/i.test(title)) {
    cleanDesc = cleanDesc
      .replace(/Prevents megaloblastic anemia,/gi, 'Promotes healthy red blood cell formation, combats')
      .replace(/megaloblastic anemia/gi, 'fatigue')
      .replace(/Rebuilds the protective myelin sheath around nerves/gi, 'Supports nervous system and cognitive function');
  }

  // 3. Universal compliance for dietary supplements
  cleanDesc = cleanDesc
    .replace(/\bcures?\b/gi, 'supports')
    .replace(/\btreats?\b/gi, 'supports');

  return { title: cleanTitle, desc: cleanDesc };
}

export const GET: APIRoute = async () => {
  const siteUrl = BRAND_CONFIG.siteUrl || 'https://www.sujatanutrilive.com';
  const shopifyDomain = import.meta.env.PUBLIC_SHOPIFY_STOREFRONT_DOMAIN || 'tvczdq-nu.myshopify.com';
  const storefrontToken = import.meta.env.PUBLIC_SHOPIFY_STOREFRONT_TOKEN || '7e0a0176aede63ce4c6b199e18684018';

  const query = `
    query GoogleMerchantProducts {
      products(first: 50) {
        edges {
          node {
            id
            handle
            title
            description
            availableForSale
            priceRange {
              minVariantPrice {
                amount
                currencyCode
              }
            }
            featuredImage {
              url
            }
            variants(first: 20) {
              edges {
                node {
                  id
                  title
                  sku
                  barcode
                  availableForSale
                  price {
                    amount
                    currencyCode
                  }
                  compareAtPrice {
                    amount
                  }
                  image {
                    url
                  }
                }
              }
            }
          }
        }
      }
    }
  `;

  let products: any[] = [];

  try {
    const res = await fetch(`https://${shopifyDomain}/api/2024-01/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Storefront-Access-Token': storefrontToken
      },
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    products = data?.data?.products?.edges || [];
  } catch (err) {
    console.error('Failed to query Shopify for Google Merchant feed:', err);
  }

  // Construct Google Base XML (RSS 2.0)
  let itemsXml = '';

  for (const edge of products) {
    const p = edge.node;
    if (!p || !p.handle) continue;
    if (p.handle === 'sujata-spirulina-powder' || p.handle === 'spirulin-powder') continue;
    // Shilajit: disapproved in Merchant Center (Unapproved supplements); keep it out of the feed.
    if (/shilajit/i.test(p.handle)) continue;

    const variantEdges = p.variants?.edges || [];
    if (variantEdges.length === 0) continue;

    const googleCategory = escapeXml((TAXONOMY.find(([re]) => re.test(p.handle)) || [null, SUPPLEMENT_CATEGORY])[1]);

    // High-resolution featured image fallback
    const rawDefaultImg = p.featuredImage?.url || `${siteUrl}/products/sujata-spirulina-powder-pouch.jpg`;
    const defaultImageUrl = rawDefaultImg.startsWith('http') ? rawDefaultImg : `${siteUrl}${rawDefaultImg}`;

    const rawCleanDesc = cleanText(p.description) || `Buy authentic ${p.title} from Sujata Nutrilive. Sold under FSSAI Central License 11526999001381, with cash on delivery and fast shipping across India.`;
    const { title: compliantTitle, desc: sanitizedDesc } = sanitizeForGoogleCompliance(p.title, rawCleanDesc);
    // Same claims guard as the storefront: drops sentences with disease, efficacy or cosmetic drug-type claims
    // (see COSMETIC_CLAIM in claims-guard). If too little survives, fall back to a plain factual line.
    const scrubbedDesc = scrubClaims(sanitizedDesc);
    const compliantDesc = scrubbedDesc.length >= 60
      ? scrubbedDesc
      : `${compliantTitle} by Sujata Nutrilive, made in India. Free shipping and cash on delivery across India.`;

    // Label-fact overrides (bottle label, 02-12-2026). Shopify's title + variant title doubled "(60 Capsules)"
    // and its description carried claims, so these items are written from the label instead.
    const override = FEED_OVERRIDES[p.handle];

    for (const vEdge of variantEdges) {
      const variant = vEdge.node;
      if (!variant) continue;
      // Turned-off variants stay out of the feed so the landing page always sells the advertised price.
      if (variant.sku === 'SJT-SP-TAB-60' || isHiddenVariant(p.handle, variant.title || '')) continue;

      const rawPrice = variant.price?.amount || p.priceRange?.minVariantPrice?.amount || '499.00';
      const formattedPrice = `${parseFloat(rawPrice).toFixed(2)} INR`;
      
      const variantId = variant.id?.replace('gid://shopify/ProductVariant/', '') || p.handle;
      const productUrl = `${siteUrl}/product/${p.handle}?variant=${variantId}`;
      
      const variantImg = override?.image || variant.image?.url || defaultImageUrl;
      const imageUrl = variantImg.startsWith('http') ? variantImg : `${siteUrl}${variantImg}`;

      // Variant title formatting (if not default title)
      const isDefaultTitle = !variant.title || variant.title.toLowerCase() === 'default title';
      const overrideTitle = typeof override?.title === 'function' ? override.title(variant.title || '') : override?.title;
      const itemTitle = overrideTitle || (isDefaultTitle ? compliantTitle : `${compliantTitle} (${variant.title})`);
      const itemDesc = override?.description || compliantDesc;

      const isAvailable = variant.availableForSale ?? p.availableForSale;
      const entity = resolveDynamicProductEntity(p, variant);

      itemsXml += `
    <item>
      <g:id>${escapeXml(variantId)}</g:id>
      <g:item_group_id>${escapeXml(p.handle)}</g:item_group_id>
      <g:title>${escapeXml(itemTitle)}</g:title>
      <g:description>${escapeXml(itemDesc.slice(0, 5000))}</g:description>
      <g:link>${escapeXml(productUrl)}</g:link>
      <g:image_link>${escapeXml(imageUrl)}</g:image_link>
      <g:condition>new</g:condition>
      <g:availability>${isAvailable ? 'in_stock' : 'out_of_stock'}</g:availability>
      <g:price>${escapeXml(formattedPrice)}</g:price>
      <g:brand>${escapeXml(entity.brand)}</g:brand>
      <g:mpn>${escapeXml(entity.mpn)}</g:mpn>
      <g:identifier_exists>${entity.identifierExists}</g:identifier_exists>
      ${entity.gtin ? `<g:gtin>${escapeXml(entity.gtin)}</g:gtin>` : ''}
      <g:product_type>${escapeXml(entity.productType)}</g:product_type>
      <g:google_product_category>${googleCategory}</g:google_product_category>
      ${(override?.highlights || []).map((h) => `<g:product_highlight>${escapeXml(h)}</g:product_highlight>`).join('')}
      <g:custom_label_0>${escapeXml(entity.customLabels.label0)}</g:custom_label_0>
      <g:custom_label_1>${escapeXml(entity.customLabels.label1)}</g:custom_label_1>
      <g:custom_label_2>${escapeXml(entity.customLabels.label2)}</g:custom_label_2>
      <g:custom_label_3>${escapeXml(entity.customLabels.label3)}</g:custom_label_3>
      <g:shipping>
        <g:country>IN</g:country>
        <g:service>Priority Express Courier</g:service>
        <g:price>0.00 INR</g:price>
      </g:shipping>
    </item>`;
    }
  }

  const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">
  <channel>
    <title>Sujata Nutrilive Official Product Feed</title>
    <link>${siteUrl}</link>
    <description>Official Google Shopping product catalog for Sujata Nutrilive (spirulina and sea buckthorn food supplements).</description>
    ${itemsXml}
  </channel>
</rss>`;

  return new Response(xmlContent, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate, max-age=0'
    }
  });
};
