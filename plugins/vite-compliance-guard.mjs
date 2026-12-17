// plugins/vite-compliance-guard.mjs
//
// Sujata Nutrilive — Build-time Compliance Guard (Vite plugin)
//
// Blocks `npm run build` the moment any scanned source file contains text
// that matches an FSSAI (Advertising & Claims Regs 2018 + Nutraceutical Regs
// 2022) or Maharashtra FDA (Nov-2026 Mundhe order) prohibited claim. It is a
// pre-emptive guardrail — it edits nothing.
//
// Scope: scans .astro / .ts / .tsx / .js / .jsx under src/pages, src/components,
// src/layouts and src/lib. Runs ONLY at `astro build`, never in dev. Fail-closed:
// zero violations = build proceeds, otherwise `throw` aborts the build.
//
// Design notes:
//  - Sentence-level allowlist for the FSSAI-mandated statutory disclaimer, so
//    the required "not intended to diagnose, treat, cure or prevent any
//    disease" line is explicitly exempt.
//  - Rules suffixed "-schema" check the raw file (JSON-LD lives in frontmatter);
//    all other rules check the visible text only, so author comments about
//    "removed foo" don't false-fire the guard.
//  - The plugin itself and src/lib/claims-guard.ts are skipped — they are the
//    rulebook, so their regex strings would otherwise flag themselves.

import fs from 'node:fs';
import path from 'node:path';

const RULES = [
  {
    id: 'disease-cure',
    pattern: /\b(cures?|curing|treats?|treating|reverses?|heals?)\s+(an(?:ae|e|a)mia|diabet\w*|pcos|nafld|hba1c|hypertension|arthritis|cancer\w*|ulcer\w*|thyroid|kidney|liver)\b/i,
    why: 'Claims to cure, treat or reverse a named disease (FSS 2018 Reg 4(5) + Nutra 2022).'
  },
  {
    id: 'miracle',
    pattern: /\bmiracle\w*\b/i,
    why: '"Miracle" implies drug-equivalent efficacy — banned by CCPA + FSSAI.'
  },
  {
    id: 'clinically-proven',
    pattern: /\bclinically[-\s]proven\b/i,
    why: '"Clinically proven" is a disallowed drug-equivalent claim for a food supplement.'
  },
  {
    id: 'clinically-validated',
    pattern: /\bclinically[-\s](validated|verified|certified)\b/i,
    why: 'Drug-equivalent clinical-validation framing.'
  },
  {
    id: 'burns-melts-fat',
    pattern: /\b(burns?|melts?|torch\w*)\s+fat\b/i,
    why: 'Anti-obesity drug-like efficacy claim.'
  },
  {
    id: 'belly-fat',
    pattern: /\bbelly\s+fat\b/i,
    why: 'Spot fat-reduction claim — drug-equivalent.'
  },
  {
    id: 'outcome-guarantee',
    pattern: /(?:100\s*%\s*(?:money[-\s]?back|refund)|money[-\s]?back\s+guarantee|१००\s*%\s*मनी[-\s]?ब(?:ै|ॅ)क|empty[-\s]?bottle\s+(?:vitality\s+)?guarantee)/i,
    why: 'Outcome-conditional refund language — regulator reads this as implicit efficacy promise.'
  },
  {
    id: 'fake-doctor-endorsement',
    pattern: /\b(Hepatologist|Nephrologist|Oncologist|Dermatologist|Gynaecologist|Gynecologist|Cardiologist|Nutritionist|Ophthalmologist)[-\s]+(Reviewed|Verified|Approved|Certified|Recommended|Endorsed)\b/i,
    why: 'Specialist-endorsement framing banned by Maharashtra FDA Nov-2026 order.'
  },
  {
    id: 'doctor-recommended',
    pattern: /\b(doctor|physician|gynaecologist|nutritionist)s?[-\s]+(recommended|approved|endorsed)\b/i,
    why: 'Doctor/nutritionist endorsement language (Maharashtra FDA Nov-2026).'
  },
  {
    id: 'disease-name-nafld',
    pattern: /\bNAFLD\b/,
    why: 'ICD-coded disease name in supplement copy.'
  },
  {
    id: 'biomarker-hba1c',
    pattern: /\bHbA1c\b/i,
    why: 'Medical biomarker — implies therapeutic monitoring of a diagnosed condition.'
  },
  {
    id: 'biomarker-alt-ast',
    pattern: /\b(ALT\/AST|ALT\s+and\s+AST|AST\s+and\s+ALT)\b/,
    why: 'Liver-enzyme biomarker — implies therapeutic monitoring.'
  },
  {
    id: 'disease-keratoconjunctivitis',
    pattern: /\bkeratoconjunctivitis\b/i,
    why: 'ICD-coded eye disease in supplement copy.'
  },
  {
    id: 'disease-sjogren',
    pattern: /\bsj[öo]gren\b/i,
    why: 'Named autoimmune disease in supplement copy.'
  },
  {
    id: 'disease-telogen-effluvium',
    pattern: /\btelogen\s+effluvium\b/i,
    why: 'ICD-coded hair-loss condition in supplement copy.'
  },
  {
    id: 'cure-anemia-hindi',
    pattern: /एनीमिया\s+(?:को|का|ठीक|दूर|से\s+मुक्ति)/,
    why: 'Hindi "cure/relieve anemia" framing.'
  },
  {
    id: 'cure-diabetes-marathi',
    pattern: /रक्तातील\s+साखर.*(?:स्थिर|नियंत्रित|कमी)/,
    why: 'Marathi "stabilises/controls blood sugar" framing.'
  },
  // ---- Hindi / Marathi (Devanagari) equivalents — high-precision phrasing only ----
  {
    id: 'cure-disease-hindi',
    pattern: /(?:रोग|बीमारी|मधुमेह|डायबिटीज|शुगर|कैंसर|थायराइड|बवासीर|गठिया)\s*(?:को\s+)?(?:जड़\s+से\s+(?:खत्म|मिटा)|(?:पूरी\s+तरह\s+)?ठीक\s+कर(?:ता|ती|ते|ेगा|ेगी))/,
    why: 'Hindi claim that a supplement cures or eliminates a disease (FSS 2018 Reg 4(5); DMR Act 1954).'
  },
  {
    id: 'cure-disease-marathi',
    pattern: /(?:रोग|आजार|मधुमेह|डायबिटीज|शुगर|कर्करोग|थायरॉईड|मूळव्याध|संधिवात)\s*(?:पूर्णपणे\s+|कायमचा\s+)?(?:बरा\s+(?:करतो|करते|होतो|होते)|मुळापासून\s+(?:नष्ट|बरा))/,
    why: 'Marathi claim that a supplement cures a disease (FSS 2018 Reg 4(5); DMR Act 1954).'
  },
  {
    id: 'miracle-devanagari',
    pattern: /चमत्कार|रामबाण/,
    why: '"Miracle / panacea" in Hindi or Marathi — drug-equivalent efficacy framing (CCPA + FSSAI).'
  },
  {
    id: 'weight-loss-devanagari',
    pattern: /वजन\s+(?:घटा(?:ए|ता|ती|ने)|कम\s+कर(?:ता|ती|ते|ने)|कमी\s+(?:करतो|करते|करण्यास|होते|होतो))/,
    why: 'Hindi/Marathi weight-loss claim — obesity is a DMR Act 1954 scheduled condition.'
  },
  {
    id: 'cosmetic-drug-claim',
    // Not when part of a URL handle or file name (e.g. /product/sujata-bridal-whitening-cream).
    pattern: /(?<![-\/\w])(?:hair[\s-]growth|anti[\s-]dandruff|anti[\s-]hair[\s-](?:thinning|fall|loss)|hair[\s-]thinning|anti[\s-]acne|whitening|dark[\s-]spot[\s-]correct\w*|spot[\s-]corrector|(?:reduc\w*|stops?|control\w*)\s+hair[\s-]fall|hair[\s-]fall\s*(?:&|and)\s*thinning|(?:hair[\s-]fall|thinning)\s+control)(?![-\w])/i,
    why: 'Cosmetic drug-type claim (acne, dandruff, hair growth/thinning, whitening): a cosmetic may cleanse, moisturise or condition only (Drugs & Cosmetics Act).'
  },
  {
    id: 'superseded-fssai-number',
    // Old registration replaced by FSSAI Central License 11526999001381 on 22-11-2026. Use BRAND_CONFIG.fssaiNumber.
    pattern: /21526027000179/,
    why: 'Superseded FSSAI registration number: use the Central License (BRAND_CONFIG.fssaiNumber).',
    scanRaw: true
  },
  {
    id: 'unverified-certification',
    // No GMP or ISO 9001 certificate is on file (owner decision 26-11-2026). Re-allow only with a copy on file,
    // attributed to the contract manufacturer's facility.
    pattern: /(?<![A-Za-z])(?:GMP[\s-]*(?:certified|certificate|facility|grade)|ISO\s*9001|ISO[\s-]+certified)(?![A-Za-z])/i,
    why: 'GMP / ISO 9001 claim without a certificate on file. Remove it, or attribute it to the contract manufacturer once a copy is on file.'
  },
  {
    id: 'absolute-heavy-metal-claim',
    // We hold no report that supports an absolute claim. Quote the manufacturer's CoA figures with attribution instead.
    pattern: /heavy[\s-]*metals?[\s-]*free|toxins?[\s-]*free|zero[\s-]+heavy[\s-]*metals?|0\.00\s*%\s*(?:heavy|जड|भारी)|जड\s*धातूमुक्त|भारी\s*धातु\S*\s*(?:से\s*)?(?:100%\s*)?मुक्त/i,
    why: 'Absolute heavy-metal / toxin-free claim: no report supports it. Quote the manufacturer batch CoA figures and name the source.'
  },
  {
    id: 'unmeasured-biomarker-figure',
    // Phycocyanin, SOD and shilajit fulvic/mineral figures have no lab report on file (owner decision 26-11-2026).
    pattern: /21\.4\s*%|२१\.४\s*%|\d[\d,]*\s*(?:units?|U)\s*\/\s*kg|\d+\s*%\+?\s*(?:active\s+|natural\s+|purified\s+)?fulvic|fulvic\s+acid\s*\(?\s*(?:standardi[sz]ed\s+to\s*)?(?:&gt;|>)?\s*\d+\s*%|84\+?\s*(?:ionic|trace)|(?:palmitoleic|omega[\s-]*7|ओमेगा\s*७)[^.]{0,25}?[\d०-९]+\s*[-–]\s*[\d०-९]+\s*%|[\d०-९]+\s*[-–]\s*[\d०-९]+\s*%\s*(?:palmitoleic|omega[\s-]*7)/i,
    why: 'Phycocyanin / SOD / fulvic-acid / trace-mineral figure without a lab report on file. Remove the number.'
  },
  // ---- Sea buckthorn: label facts only (owner decision 02-12-2026) ----------
  // The bottle label is the only source: 500 mg extract per 0.5 g veg capsule, no origin or extraction
  // documents on file, no omega-7 figure. Slugs (pure-himalayan-sea-buckthorn-…) are not matched.
  {
    id: 'sb-unverified-origin',
    pattern: /(?<![-\/\w])(?:himalayan|himalayas|ladakh|हिमालय\S*|लद्दाख\S*|लडाख\S*)(?![-\w])[^.।\n<]{0,40}(?:sea[\s]+buckthorn|सी\s*बक[थ]ॉर्न)|(?:sea[\s]+buckthorn|सी\s*बक[थ]ॉर्न)[^.।\n<]{0,40}(?<![-\/\w])(?:himalayan|himalayas|ladakh|हिमालय\S*|लद्दाख\S*|लडाख\S*)(?![-\w])/i,
    why: 'Sea buckthorn origin (Himalayan / Ladakh) has no document on file. Use label facts only.'
  },
  {
    id: 'sb-unverified-process',
    pattern: /(?:cold[\s-]*press\w*|कोल्ड[\s-]*प्रेस्?\S*|sub[\s-]*40|below\s*40\s*°?\s*C|under\s*40\s*°?\s*C)[^.।\n<]{0,60}(?:sea[\s]+buckthorn|सी\s*बक[थ]ॉर्न|omega[\s-]*7)|(?:sea[\s]+buckthorn|सी\s*बक[थ]ॉर्न)[^.।\n<]{0,60}(?:cold[\s-]*press\w*|कोल्ड[\s-]*प्रेस्?\S*)/i,
    why: 'Sea buckthorn extraction method has no document on file.'
  },
  {
    id: 'sb-unverified-figure',
    pattern: /12\s*(?:x|×|times)\s*(?:more\s+)?vitamin\s*c|vitamin\s*c[^.<]{0,20}12\s*(?:x|×|times)|190\s*\+?\s*(?:bioactive|nutrients?|compounds?|actives)|12,?000\s*\+?\s*(?:feet|ft)|3\s*[x×]\s*higher|१९०\s*(?:पेक्षा|से)|१२\s*गुना|12\s*गुना/i,
    why: 'Unverified sea buckthorn figure (12× vitamin C, 190+ compounds, 12,000 ft, 3× absorption).',
    scanRaw: true
  },
  // ---- Spirulina process / ranking / tablet claims (owner decision 05-12-2026) ----
  // Spirulina is grown and processed by the contract manufacturer in Surat; no document on file
  // supports a cultivation-structure or drying-temperature claim. Generic wording such as
  // "dry spirulina below 40 °C" stays allowed.
  // Owner decision 17-12-2026: no document supports "hydro-cultivated", "chemical-free",
  // "dried below 40 °C", "cold-pressed" or "live enzymes" for Sujata spirulina either.
  {
    id: 'unverified-cultivation-wording',
    pattern: /hydro[\s-]*cultivat|hydroponic|chemical[\s-]*free|without\s+chemicals|\bdried\s+(?:at\s+(?:a\s+)?low[\s-]+temperature\s*\(?\s*)?(?:below|under)\s*40|cold[\s-]*pressed\s+(?:spirulina|powder)|live\s+enzymes|केमिकल[\s-]*(?:मुक्त|फ्री)|रसायन[\s-]*मुक्त|शून्य\s+केमिकल\s+शुद्ध/i,
    why: 'Cultivation or processing claim with no supporting document (owner decision 17-12-2026). Use NABL report LAL-NN-131125023 and FSSAI 11526999001381 facts instead.',
    scanRaw: true
  },
  {
    id: 'unverified-process-claim',
    pattern: /hydro[\s-]*domes?|हा[यइ]ड्रो[\s-]*डोम|\bcryo|क्रायो|sub[\s-]*40\b|सब[\s-]*४०/i,
    why: 'Cultivation-structure or drying-temperature claim with no supporting document (owner decision 05-12-2026).',
    scanRaw: true
  },
  {
    id: 'self-ranking',
    pattern: /\branks?(?:ed)?\s+(?:as\s+)?(?:the\s+)?#\s*1\b|#\s*1\s+best\b|\bnumber\s*(?:one|1)\s+(?:spirulina\s+|sea\s+buckthorn\s+)?brand|\bNo\.?\s*1\s+(?:spirulina\s+|sea\s+buckthorn\s+)?brand|practitioner[\s-]*grade/i,
    why: 'Self-awarded ranking or grade: a self-serving review claim (owner decision 05-12-2026).',
    scanRaw: true
  },
  {
    id: 'tablet-binder-claim',
    // The signed CoA covers capsules and raw powder only; no tablet spec sheet on file.
    pattern: /tablet\w*[^.।\n<]{0,60}(?:\bno|zero|0\s*%|0\s*g|without|free\s+of)[\s\w-]{0,20}binders?|(?:\bno|zero|0\s*%|0\s*g)[\s-]*(?:chemical\s+|synthetic\s+|added\s+)?binders?[^.।\n<]{0,60}tablet|binder[\s-]*free[^.।\n<]{0,60}tablet|tablet\w*[^.।\n<]{0,60}binder[\s-]*free|(?:गोळ्या|टॅबलेट|टैबलेट)[^.।\n<]{0,80}(?:शून्य|बिना|विना)[^.।\n<]{0,20}बाईंडर/i,
    why: 'Tablets: no signed spec sheet supports a binder-free claim (owner decision 05-12-2026).',
    scanRaw: true
  },
  {
    id: 'unverified-authority-endorsement',
    // No WHO / NASA / UN declaration or WHO intake limit for spirulina is on record; no "medical verified" review exists.
    pattern: /(?:\bWHO\b|\bNASA\b|नासा|जागतिक\s+आरोग्य\s+संघटन|विश्व\s+स्वास्थ्य\s+संगठन)[^.।\n]{0,140}(?:superfood|सुपरफूड|declared|घोषित|safe\s+upper|upper\s+(?:limit|intake)|संपूर्ण\s+सुरक्षित)|\bWHO\s+safe\b|Medical(?:ly)?\s+Verified/i,
    why: 'Unverifiable authority endorsement (WHO/NASA superfood, WHO upper limit, "Medical Verified"): owner rule 26-11-2026, 100% verifiable claims only.',
    scanRaw: true
  },
  {
    id: 'doctor-recommends-devanagari',
    pattern: /डॉक्टर(?:्स)?\s+(?:शिफारस\s+करतात|सलाह\s+देते\s+हैं|सुझाते\s+हैं|रेकमेंड)/,
    why: 'Hindi/Marathi "doctors recommend" endorsement (Maharashtra FDA Nov-2026).',
    scanRaw: true
  },
  {
    id: 'false-manufacturer-claim',
    pattern: /Direct\s+D2C\s+Manufacturer/i,
    why: 'Sujata Nutrilive is the marketer; Spiru Swastha India Pvt Ltd manufactures.',
    scanRaw: true
  },
  // ---- Schema-field rules (run against raw file, not stripped text) --------
  {
    id: 'schema-medicalcondition',
    pattern: /"@type"\s*:\s*"MedicalCondition"/,
    why: 'MedicalCondition JSON-LD type — forbidden declarative schema in supplement marketing.',
    scanRaw: true
  },
  {
    id: 'schema-mechanismofaction',
    pattern: /"mechanismOfAction"\s*:/,
    why: 'mechanismOfAction schema field — drug-equivalent framing.',
    scanRaw: true
  },
  {
    id: 'schema-medicalwebpage-learn',
    pattern: /"@type"\s*:\s*(\[\s*"MedicalWebPage"|"MedicalWebPage"\s*(?:,|\]))/,
    why: 'MedicalWebPage dual-typing on a supplement learn page — declares the page as medical information to Google.',
    scanRaw: true,
    scopeGlob: /[\\/]src[\\/]pages[\\/]learn[\\/]/
  }
];

// Sentences that match this pattern are exempt — the FSSAI-mandated statutory
// disclaimer itself legitimately uses words like "treat", "cure", "diagnose".
const DISCLAIMER_WHITELIST = /(?:not\s+intended\s+to\s+diagnose|not\s+a\s+substitute\s+for|not\s+(?:meant|a\s+medicine)\s+to\s+(?:treat|cure)|is\s+not\s+a\s+cure\s+for|किसी.*रोग.*इलाज\s+नहीं|दवा\s+नहीं|किसी\s+रोग\s+का\s+(?:निदान|उपचार|इलाज)\s+नहीं|not\s+a\s+medicine|औषध\s+नाही|कोणत्याही\s+(?:आजाराचे|रोगाचे).*(?:निदान|उपचार).*नाही)/i;

function stripFrontmatter(src) {
  return src.replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '');
}

function extractVisibleText(source) {
  let s = stripFrontmatter(source);
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, ' ');
  return s;
}

function sentenceList(text) {
  return text.match(/[^.!?।\n]+[.!?।\n]/g) || [text];
}

// seo-change-log.json records past titles verbatim (an audit trail), so it is not live copy.
const SKIP_FILE_RE = /(claims-guard\.ts|vite-compliance-guard\.mjs|seo-change-log\.json)$/;
const SCAN_FILE_RE = /\.(astro|ts|tsx|js|jsx|mjs|md|mdx|json)$/i;
// public/*.txt minus robots and verification-key files.
const PUBLIC_TXT_RE = /^(?!robots|indexnow|google|bing|[0-9a-f]{20,}|sujatanutrilive2026indexer).*\.txt$/i;
const SCAN_DIRS = ['src/pages', 'src/components', 'src/layouts', 'src/lib', 'src/content', 'src/data', 'src/config'];

// A page whose URL names a disease or a weight-loss outcome is a claim by itself, whatever the copy says
// (DMR Act 1954 schedule: diabetes, obesity, cancer, arthritis ...). Checked on route file paths under src/pages.
const DISEASE_ROUTE_RE = /(diabet|obesity|weight-?loss|fat-?loss|fatty-?liver|cancer|arthritis|thyroid|dry-?eyes|an(?:a)?emia|pcos|hypertension|\bcures?\b)/i;

function walkCollect(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCollect(p, out);
    else if (SCAN_FILE_RE.test(entry.name) && !SKIP_FILE_RE.test(p)) out.push(p);
  }
}

export function scanRoute(file, root = process.cwd()) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (!rel.startsWith('src/pages/')) return [];
  const m = rel.match(DISEASE_ROUTE_RE);
  return m ? [{ rule: 'disease-route', why: 'Route names a disease or weight-loss outcome (DMR Act 1954 / FSSAI).', excerpt: rel }] : [];
}

export function scanOne(file) {
  return scanSource(file, fs.readFileSync(file, 'utf8'));
}

export function scanSource(file, raw) {
  const visible = extractVisibleText(raw);
  const violations = [];
  for (const rule of RULES) {
    if (rule.scopeGlob && !rule.scopeGlob.test(file)) continue;
    const target = rule.scanRaw ? raw : visible;
    const m = target.match(rule.pattern);
    if (!m) continue;
    const sentence = sentenceList(target).find((s) => rule.pattern.test(s));
    if (sentence && DISCLAIMER_WHITELIST.test(sentence)) continue;
    violations.push({
      rule: rule.id,
      why: rule.why,
      excerpt: (sentence || m[0]).replace(/\s+/g, ' ').trim().slice(0, 200)
    });
  }
  return violations;
}

function format(violationsByFile, root) {
  const total = Object.values(violationsByFile).reduce((n, v) => n + v.length, 0);
  const lines = [
    '',
    '🛑 Sujata Compliance Guard — BUILD BLOCKED',
    '',
    `   ${total} violation(s) in ${Object.keys(violationsByFile).length} file(s).`,
    '   Framework: FSSAI Advertising & Claims Regs 2018 + Nutraceutical Regs 2022',
    '              + Maharashtra FDA (Tukaram Mundhe) Nov-2026 enforcement order.',
    ''
  ];
  for (const [file, viols] of Object.entries(violationsByFile)) {
    lines.push(`  ✕ ${path.relative(root, file).replace(/\\/g, '/')}`);
    for (const v of viols) {
      lines.push(`      · [${v.rule}] ${v.why}`);
      lines.push(`        "${v.excerpt}"`);
    }
    lines.push('');
  }
  lines.push('Fix the flagged sentences and re-run `npm run build`.');
  lines.push('See /src/lib/claims-guard.ts for the approved language patterns.');
  lines.push('');
  return lines.join('\n');
}

export default function viteComplianceGuard() {
  return {
    name: 'sujata-compliance-guard',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      const root = process.cwd();
      const files = [];
      for (const d of SCAN_DIRS) walkCollect(path.join(root, d), files);
      // AI-facing text files (llms.txt, llms-full.txt) are copy too.
      const pub = path.join(root, 'public');
      if (fs.existsSync(pub)) {
        for (const e of fs.readdirSync(pub, { withFileTypes: true })) {
          if (e.isFile() && PUBLIC_TXT_RE.test(e.name)) files.push(path.join(pub, e.name));
        }
      }

      const violationsByFile = {};
      for (const f of files) {
        const v = [...scanRoute(f, root), ...scanOne(f)];
        if (v.length) violationsByFile[f] = v;
      }

      if (Object.keys(violationsByFile).length > 0) {
        throw new Error(format(violationsByFile, root));
      }

      this.info?.(`✅ Sujata Compliance Guard — ${files.length} files scanned, zero violations.`);
      // Also log, since Vite info may be suppressed in some adapters.
      console.log(`\n✅ Sujata Compliance Guard — ${files.length} files scanned, zero FSSAI/FDA violations.\n`);
    }
  };
}
