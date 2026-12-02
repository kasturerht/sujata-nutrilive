// src/config/lab-reports.mjs — the only lab values pages may quote.
// Source: Lilaba Analytical Laboratories test report LAL-NN-131125023 (pages 4-5 of
// /NABL-Report-Sujata.pdf). Values below are copied from that report, nothing else. The manufacturer's
// own batch certificate (page 2: C-phycocyanin, SOD, heavy metals) is NOT a NABL lab report and is not
// listed here. Ingredients without a report (sea buckthorn, moringa, shilajit, B12) must not quote lab
// values: use LABEL_FACTS and live Shopify prices instead.

export const NABL_REPORTS = {
  'LAL-NN-131125023': {
    ingredient: 'spirulina',
    lab: 'Lilaba Analytical Laboratories LLP, Surat',
    accreditation: 'NABL certificate TC-7179 (as stated in the brand dossier)',
    sample: 'Spirulina powder, batch SP/SS/Nov01/2025 (mfg 11/2025, exp 10/2027)',
    issued: '2025-11-17',
    pdf: '/NABL-Report-Sujata.pdf',
    pages: '4-5',
    // per 100 g unless the unit says otherwise
    results: [
      { name: 'Protein', value: 62.39, unit: '%' },
      { name: 'Carbohydrate', value: 19.99, unit: '%' },
      { name: 'Fat', value: 7.71, unit: '%' },
      { name: 'Dietary fibre', value: 3.59, unit: '%' },
      { name: 'Sugar', value: 3.17, unit: '%' },
      { name: 'Moisture', value: 4.12, unit: '%' },
      { name: 'Ash', value: 5.79, unit: '%' },
      { name: 'Energy', value: 398.91, unit: 'kcal/100 g' },
      { name: 'Iron (as Fe)', value: 290.89, unit: 'mg/kg' },
      { name: 'Calcium (as Ca)', value: 1407.91, unit: 'mg/kg' },
      { name: 'Potassium (as K)', value: 13972.57, unit: 'mg/kg' },
      { name: 'Sodium (as Na)', value: 10924.51, unit: 'mg/kg' },
      { name: 'Vitamin A', value: 182.47, unit: 'µg/100 g' },
      { name: 'Vitamin C', value: 12.79, unit: 'mg/100 g' },
      { name: 'Vitamin E', value: 5.61, unit: 'mg/100 g' },
    ],
    belowQuantification: ['Vitamin D', 'Cholesterol', 'Trans fat', 'Added sugar', 'Sucrose'],
  },
};

export const ingredientsWithNablReport = () => new Set(Object.values(NABL_REPORTS).map((r) => r.ingredient));

export function reportFor(ingredient) {
  const entry = Object.entries(NABL_REPORTS).find(([, r]) => r.ingredient === ingredient);
  return entry ? { id: entry[0], ...entry[1] } : null;
}

// Label facts as published on the brand's own product listings (Shopify), 2026-11-25.
export const LABEL_FACTS = {
  'sujata-spirulina-tablets': { unit: 'tablet', perUnitMg: 500, ingredient: 'Spirulina powder', dose: '1 to 2 tablets twice a day with water', unitsPerDayMin: 2, unitsPerDayMax: 4 },
  'sujata-spirulina-capsules': { unit: 'capsule', perUnitMg: 500, ingredient: 'Spirulina powder in a vegetarian capsule', dose: '1 capsule twice a day after breakfast and lunch', unitsPerDayMin: 2, unitsPerDayMax: 2 },
  'sujata-sea-buckthorn-capsules': { unit: 'capsule', perUnitMg: 500, ingredient: 'Sea buckthorn (Hippophae rhamnoides) extract powder in a 0.5 g vegetarian capsule', dose: '1 capsule twice a day with water after meals, or as directed by the physician', unitsPerDayMin: 2, unitsPerDayMax: 2 },
};

// Sea buckthorn capsules: full bottle label (owner photos of the physical bottle, batch SV/CB/004, Mfg Nov 2026).
// Single source for the product page, the merchant feed and the guides. No origin or extraction-method
// documents exist, so nothing here says where the berries grow or how the extract is made.
// The printed brand FSSAI is the application reference; online we always show the issued Central License.
export const SEA_BUCKTHORN_LABEL = {
  form: 'Extract powder in a vegetarian capsule (not an oil softgel)',
  perCapsule: 'Each capsule (0.5 g) contains Sea buckthorn (Hippophae rhamnoides) Extract 500 mg',
  count: 60,
  servingSize: '2 capsules',
  servingsPerContainer: 30,
  dose: '1 capsule twice a day with water after the meals, or as directed by the physician',
  mrp: 799,
  bestBefore: '24 months from manufacture',
  barcode: null,
  manufacturer: 'Spiru Swastha India Pvt. Ltd., Mangrol, Surat, Gujarat',
  manufacturerFssai: '10723998000433',
  marketer: 'Sujata Nutrilive Agrotech, Plot No. 125, ITI Ambad Link Road, Behind C2 Bhavan, Khutwadnagar, Kamatwada, Nashik, Maharashtra 422008',
  brandFssai: '11526999001381',
  // [nutrient, per capsule (0.5 g), per 100 g]
  nutrition: [
    ['Energy', '4.3 kcal', '860.66 kcal'],
    ['Total fat', '0.47 g', '93.86 g'],
    ['Saturated fat', '0.08 g', '17.68 g'],
    ['Trans fat', '0 g', '0 g'],
    ['Cholesterol', '0 mg', '0 mg'],
    ['Omega 3 fatty acid', '0.0701 g', '14.02 g'],
    ['Omega 6 fatty acid', '0.137 g', '27.45 g'],
    ['Omega 9 fatty acid', '0.0963 g', '19.26 g'],
    ['Protein', '0.0008 g', '0.16 g'],
    ['Carbohydrate', '0.027 g', '5.32 g'],
    ['Sugar', '0 g', '0 g'],
    ['Vitamin A', '3.55 mcg', '710 mcg'],
    ['Vitamin E', '0.35 mg', '70 mg'],
    ['Vitamin C', '4.5 mg', '900 mg'],
  ],
};
