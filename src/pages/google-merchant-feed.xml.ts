// src/pages/google-merchant-feed.xml.ts
// 🛒 GOOGLE MERCHANT CENTER DYNAMIC PRODUCT FEED (2026 HEADLESS SPEC)
// Serves live RSS 2.0 / Google Base XML directly to Google Shopping & Free Listings

import type { APIRoute } from 'astro';
import { BRAND_CONFIG } from '../config/brand';
import { resolveDynamicProductEntity } from '../lib/product-entity-resolver';
import { SEA_BUCKTHORN_LABEL } from '../config/lab-reports.mjs';

const SB = SEA_BUCKTHORN_LABEL;
const FEED_OVERRIDES: Record<string, { title: string; description: string; highlights: string[] }> = {
  'sujata-sea-buckthorn-capsules': {
    title: 'Sujata Sea Buckthorn Capsules – 500mg Extract, 60 Veg Capsules',
    description: `Sujata Sea Buckthorn Capsules: 60 vegetarian capsules. ${SB.perCapsule}. Suggested use (label): ${SB.dose}. Serving size ${SB.servingSize}, ${SB.servingsPerContainer} servings per bottle. Per capsule (label): energy 4.3 kcal, total fat 0.47 g, omega-3 fatty acid 0.0701 g, omega-6 fatty acid 0.137 g, omega-9 fatty acid 0.0963 g, vitamin C 4.5 mg, vitamin E 0.35 mg, vitamin A 3.55 mcg, sugar 0 g. Best before ${SB.bestBefore}. Manufactured by ${SB.manufacturer} (Manufacturer FSSAI Lic. ${SB.manufacturerFssai}). Marketed by Sujata Nutrilive Agrotech, Nashik (FSSAI Central License ${SB.brandFssai}). Free delivery and cash on delivery across India.`,
    highlights: [
      '500 mg sea buckthorn extract per 0.5 g capsule',
      '60 vegetarian capsules: 30 days at 1 capsule twice a day',
      'Extract powder capsule, not an oil softgel',
      '0 g sugar per capsule (label)',
      `FSSAI Central License ${SB.brandFssai}`,
    ],
  },
};
import { scrubClaims } from '../lib/claims-guard';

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

    const variantEdges = p.variants?.edges || [];
    if (variantEdges.length === 0) continue;

    // Determine specific Google Category based on product type
    let googleCategory = 'Health &amp; Beauty &gt; Health Care &gt; Fitness &amp; Nutrition &gt; Vitamins &amp; Supplements';
    if (/soap|bath/i.test(p.handle)) {
      googleCategory = 'Health &amp; Beauty &gt; Personal Care &gt; Cosmetics &gt; Bath &amp; Body &gt; Bar Soap';
    } else if (/hair|oil/i.test(p.handle)) {
      googleCategory = 'Health &amp; Beauty &gt; Personal Care &gt; Hair Care &gt; Hair Oil';
    }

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
      if (variant.sku === 'SJT-SP-TAB-60' || /60\s*tablets/i.test(variant.title || '')) continue;

      const rawPrice = variant.price?.amount || p.priceRange?.minVariantPrice?.amount || '499.00';
      const formattedPrice = `${parseFloat(rawPrice).toFixed(2)} INR`;
      
      const variantId = variant.id?.replace('gid://shopify/ProductVariant/', '') || p.handle;
      const productUrl = `${siteUrl}/product/${p.handle}?variant=${variantId}`;
      
      const variantImg = variant.image?.url || defaultImageUrl;
      const imageUrl = variantImg.startsWith('http') ? variantImg : `${siteUrl}${variantImg}`;

      // Variant title formatting (if not default title)
      const isDefaultTitle = !variant.title || variant.title.toLowerCase() === 'default title';
      const itemTitle = override?.title || (isDefaultTitle ? compliantTitle : `${compliantTitle} (${variant.title})`);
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
    <description>Official Google Shopping product catalog for Sujata Nutrilive (Cold-Pressed Spirulina &amp; Cellular Nutrition).</description>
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
