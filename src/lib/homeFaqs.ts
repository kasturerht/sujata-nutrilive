// src/lib/homeFaqs.ts
// Single source for the homepage FAQ. Rendered visibly in StoreAuthorityVault AND emitted as
// FAQPage schema in StoreLayout — Google requires both to match exactly, so edit only here.
// Compliance rules: no disease-cure claims, no unverified lab claims, no "organic".
import { BRAND_CONFIG } from '../config/brand';

const lab = BRAND_CONFIG.labReport;

export interface HomeFaq {
  question: string;
  answer: string;
  lang?: 'en' | 'hi' | 'mr';
}

export const homeFaqs: HomeFaq[] = [
  {
    question: "How do I know Sujata Spirulina is genuine and lab tested?",
    answer: `We publish our full lab report. ${lab.lab} report #${lab.number} (batch ${lab.batch}, issued ${lab.issueDate}) measured ${lab.proteinPct}% protein and ${lab.ironMgPerKg} mg/kg iron in our spirulina powder. Sujata Nutrilive Agrotech holds FSSAI Central License #${BRAND_CONFIG.fssaiNumber}. You can download the complete report from our homepage.`
  },
  {
    question: "Will it smell fishy or swampy like other spirulina?",
    answer: "Capsules and tablets are swallowed whole with water, so you notice little taste or smell. The vegetarian capsules have no noticeable odour; the powder has a light, fresh green taste."
  },
  {
    question: "Can I take spirulina if I have thyroid, diabetes or high BP?",
    answer: "Spirulina is a food supplement, not a medicine, and it should never replace your prescribed treatment. Please speak to your doctor before starting if you have an autoimmune condition (including Hashimoto's thyroiditis), take blood thinners, have phenylketonuria (PKU), or are pregnant or breastfeeding. If you take thyroid medicine, keep at least 4 hours between it and spirulina, as with any iron- or calcium-containing supplement."
  },
  {
    question: "Does spirulina cause gas, acidity or stomach upset?",
    answer: "Some people notice mild bloating or loose stools in the first few days as the body adjusts to the extra protein and fibre. Start with 1 capsule after breakfast for the first week, drink plenty of water, then move to the full 2 capsules a day. If discomfort continues, stop and consult your doctor."
  },
  {
    question: "Powder or capsules: which should I choose?",
    answer: "Both contain the same 100% spirulina; the manufacturer's batch CoA covers capsules and powder. Choose capsules (2 a day, about 1 g) for a zero-taste, travel-friendly routine. Choose powder (1 scoop, about 3 g) if you like mixing it into lemon water, smoothies or coconut water and want a larger daily serving."
  },
  {
    question: "Why choose Sea Buckthorn capsules over bottled sea buckthorn juice?",
    answer: "It depends on your routine. A capsule gives a fixed amount (500 mg sea buckthorn extract in each Sujata veg capsule) and is easy to carry; juices vary by brand in sugar, preservatives and storage, so read the juice label. Our capsule label lists 0 g sugar per capsule."
  },
  {
    question: "What is Sea Buckthorn and why do people take it?",
    answer: "Sea buckthorn (Hippophae rhamnoides) is an orange berry used for everyday antioxidant nutrition. Each Sujata Sea Buckthorn veg capsule provides 500 mg extract powder with Omega 3, 6 & 9 fatty acids, Vitamin C, E, A, and 0 g sugar per capsule (label dose: 1 capsule twice daily after meals).",
  },
  {
    question: "What is Spirulina and why is it part of a daily routine?",
    answer: `Spirulina is a protein-rich blue-green microalga. Per Sujata's NABL report (${lab.number}), our spirulina measures ${lab.proteinPct}% plant protein and ${lab.ironMgPerKg} mg/kg natural iron, supporting everyday nutrition alongside a balanced diet.`,
  },
  {
    question: "How does your 90-Day Satisfaction Return Policy work?",
    answer: "Sujata products are dietary supplements, not medicines, and we make no guarantee of any specific health outcome. If, after using the product consistently for up to 90 days, you are not satisfied, contact our support team within 7 calendar days to process a return in line with our Refund Policy. Individual experience varies with diet, lifestyle and consistency."
  }
];
