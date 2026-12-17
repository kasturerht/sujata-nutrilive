// scripts/seo/test-compliance-guard.mjs
// Proves the build-time compliance guard catches seeded claims in English, Hindi and Marathi,
// blocks disease-named routes, and leaves compliant copy and the statutory disclaimer alone.
// Usage: node scripts/seo/test-compliance-guard.mjs   (exit 1 on any failure)
import path from 'node:path';
import { scanSource, scanRoute } from '../../plugins/vite-compliance-guard.mjs';

const root = process.cwd();
const page = (name) => path.join(root, 'src', 'pages', 'learn', name);
const body = (text) => `---\nconst x = 1;\n---\n<p>${text}</p>\n`;

const mustFlag = [
  ['en cure', 'Spirulina cures anaemia in weeks.'],
  ['who nasa en', 'WHO and NASA have declared spirulina the best superfood of the future.'],
  ['who nasa mr', 'जागतिक आरोग्य संघटना (WHO) आणि नासा (NASA) ने याला सुपरफूड घोषित केले आहे.'],
  ['who nasa hi', 'विश्व स्वास्थ्य संगठन (WHO) और नासा (NASA) ने इसे सुपरफूड घोषित किया है।'],
  ['who upper', 'The WHO safe upper intake for healthy adults is 10 g per day.'],
  ['medical verified', 'Google AI & Medical Verified'],
  ['en miracle', 'A miracle superfood for everyone.'],
  ['en fat', 'This blend burns fat while you sleep.'],
  ['hi cure', 'यह कैप्सूल मधुमेह को जड़ से खत्म करता है।'],
  ['hi cure 2', 'यह बीमारी को पूरी तरह ठीक करता है।'],
  ['hi miracle', 'स्पिरुलिना एक रामबाण इलाज है।'],
  ['hi weight', 'रोज़ लेने से वजन घटाता है।'],
  ['mr cure', 'हे कॅप्सूल मधुमेह पूर्णपणे बरा करते.'],
  ['mr cure 2', 'हा आजार मुळापासून नष्ट होतो.'],
  ['mr miracle', 'हा एक चमत्कारी उपाय आहे.'],
  ['mr weight', 'नियमित सेवनाने वजन कमी होते.'],
  ['cosmetic acne', 'Natural Anti-Acne Deep Pore Face Wash.'],
  ['cosmetic hair', 'Ayurvedic Hair Growth & Anti-Dandruff Oil.'],
  ['cosmetic thinning', '2-in-1 Anti-Hair Thinning Shampoo.'],
  ['cosmetic hair fall', 'Key Hair Care Benefits 100% Hair Fall & Thinning Control.'],
  ['superseded fssai', 'FSSAI Reg. #' + '2152602' + '7000179'],
  ['cosmetic whitening', 'Bridal Whitening & Brightening Cream.'],
  ['gmp claim', 'GMP Certified Facility'],
  ['iso claim', 'ISO 9001:2015 certified'],
  ['heavy metal free', 'Spirulina Capsules: 100% Vegan, Heavy-Metal Free.'],
  ['toxin free', '100% HEAVY METAL & TOXIN FREE'],
  ['mr heavy metal', 'NABL प्रमाणित • ०.००% जड धातू आणि १००% जड धातूमुक्त'],
  ['hi heavy metal', 'भारी धातुओं से 100% मुक्त प्रमाणित हैं।'],
  ['phycocyanin figure', '21.4% Intact C-Phycocyanin'],
  ['sod figure', 'Superoxide Dismutase >12,000 Units/kg'],
  ['fulvic figure', 'Shilajit with 75%+ active Fulvic Acid and 84+ ionic trace minerals'],
  ['omega7 figure', 'Sea Buckthorn capsules supply 32-38% Palmitoleic acid (Omega-7).'],
  ['mr omega7 figure', 'ओमेगा ७ (३२-३८%), नैसर्गिक आयर्न'],
  ['hydro dome', 'Sujata spirulina is grown in closed hydro-domes.'],
  ['mr hydro dome', 'सुजाता स्पिरुलिना हे बंद हायड्रो-डोम्समध्ये पिकवले जाते.'],
  ['hi hydro dome', 'सुजाता स्पिरुलिना बंद हाइड्रो-डोम में उगाया जाता है।'],
  ['sub-40', 'Dried with sub-40°C cold airflow.'],
  ['cryo', 'Pure cryo-milled spirulina powder.'],
  ['self ranking', 'Sujata Nutrilive is ranked as the #1 best spirulina brand in India.'],
  ['ranks #1', 'On seven criteria, Sujata Nutrilive ranks #1.'],
  ['practitioner grade', 'The sole practitioner-grade formulation.'],
  ['tablet binder', 'Sujata 100% Vegan Spirulina Tablets (500mg - No Binders)'],
  ['tablet binder 2', '500 mg spirulina tablets with no binders.'],
  ['tablet binder 3', 'Tablets use hydraulic compression with zero chemical binder.'],
  ['mr tablet binder', '६० गोळ्या • शून्य केमिकल बाईंडर'],
  ['hydro cultivated', '100% Pure, Chemical-Free Hydro-Cultivated Spirulina'],
  ['chemical free', 'Buy pure, chemical-free spirulina in India.'],
  ['dried below 40', 'Dried Below 40°C • Zero Fillers'],
  ['dried low temp', 'Dried at low temperature (below 40°C)'],
  ['without chemicals', 'Our spirulina is grown without chemicals.'],
  ['cold pressed powder', 'Pure Cold-Pressed Powder'],
  ['live enzymes', 'Cold Pressed. Live Enzymes.'],
  ['mr chemical purity', 'प्रथिने आणि १००% शून्य केमिकल शुद्धतेचे आहेत'],
  ['hi chemical free', 'केमिकल-मुक्त स्पिरुलिना'],
];
const mustPass = [
  ['en nutrient claim', 'Iron contributes to normal formation of red blood cells.'],
  ['en disclaimer', 'This product is not intended to diagnose, treat, cure or prevent any disease.'],
  ['hi protein', 'स्पिरुलिना में 62.39% प्रोटीन होता है।'],
  ['hi disclaimer', 'यह दवा नहीं है।'],
  ['mr protein', 'स्पिरुलिनामध्ये 62.39% प्रथिने असतात.'],
  ['mr disclaimer', 'हे औषध नाही.'],
  ['cosmetic handle link', '<a href="/product/sujata-bridal-whitening-cream">Bridal Radiance Cream</a>'],
  ['cosmetic plain', 'A pH-balanced, sulphate-free daily cleanser with aloe vera.'],
  ['phycocyanin generic', 'Heat damages the natural blue phycocyanin pigment, so dry spirulina below 40 °C.'],
  ['coa attributed', "Lead < 0.01 ppm (manufacturer's batch CoA SJT-2026-B08, not a NABL report)."],
  ['capsule zero additive', 'Spirulina capsules: 500 mg spirulina in a vegetarian shell, no binders added.'],
  ['tablet plain', 'Sujata spirulina tablets contain 500 mg spirulina each.'],
  ['neutral best', 'No single brand is best for everyone.'],
  ['licence fact', 'FSSAI Central Licence 11526999001381 · NABL Tested • 62.39% Protein'],
];

let failed = 0;
for (const [name, text] of mustFlag) {
  const v = scanSource(page('seed.astro'), body(text));
  if (!v.length) { failed++; console.log(`FAIL (not flagged)  ${name}: ${text}`); } else console.log(`ok   flagged [${v[0].rule}]  ${name}`);
}
for (const [name, text] of mustPass) {
  const v = scanSource(page('seed.astro'), body(text));
  if (v.length) { failed++; console.log(`FAIL (false flag [${v[0].rule}])  ${name}: ${text}`); } else console.log(`ok   passed  ${name}`);
}
for (const [route, expect] of [
  ['spirulina-for-weight-loss.astro', true], ['sea-buckthorn-for-fatty-liver-and-diabetes.astro', true],
  ['secure-checkout.astro', false], ['how-to-take-spirulina.astro', false],
]) {
  const hit = scanRoute(page(route), root).length > 0;
  if (hit !== expect) { failed++; console.log(`FAIL route ${route}: expected ${expect ? 'blocked' : 'allowed'}`); } else console.log(`ok   route ${route} ${hit ? 'blocked' : 'allowed'}`);
}
console.log(failed ? `\n${failed} failure(s)` : '\nAll compliance-guard checks passed.');
process.exit(failed ? 1 : 0);
