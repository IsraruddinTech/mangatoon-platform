interface ComicThemePalette {
  bg: string;
  panelBg: string;
  accent: string;
  secondary: string;
  ink: string;
  title: string;
  heroName: string;
  setting: string;
  lines: string[][];
}

const COMIC_THEMES: Record<string, ComicThemePalette> = {
  'crimson-eclipse': {
    bg: '#0E0E14',
    panelBg: '#171722',
    accent: '#E11D48',
    secondary: '#FB7185',
    ink: '#F4F4F6',
    title: 'Crimson Eclipse',
    heroName: 'Kaelen',
    setting: 'Jembatan Benteng Obsidian',
    lines: [
      ['Gerhana merah kembali naik di atas Menara Kegelapan.', 'Bilah ini belum selesai menuntut balas.'],
      ['Angin dingin membawa aroma abu dari timur.', 'Seseorang menembus gerbang luar malam ini!'],
      ['Jangan mundur selangkah pun—segel kuno mulai retak.', 'Aktifkan teknik Pedang Bayangan!'],
      ['Cahaya merah menyala menembus kabut tebal.', 'Pertarungan sesungguhnya baru saja dimulai.'],
    ],
  },
  'tokyo-clockwork': {
    bg: '#101218',
    panelBg: '#181C24',
    accent: '#F97316',
    secondary: '#F59E0B',
    ink: '#F8FAFC',
    title: 'Tokyo Clockwork',
    heroName: 'Renji',
    setting: 'Distrik Shinjuku Neo-Meiji',
    lines: [
      ['Tepat pukul 02.14, semua jam menara di distrik selatan berhenti.', 'Ini bukan kerusakan mekanis biasa.'],
      ['Roda gigi kuningan ini terukir simbol Sindikat Kronos.', 'Siapa yang memutar ulang waktu kota ini?'],
      ['Hujan mengaburkan jejak kaki di gang lentera merah.', 'Tunggu—ada saksi yang memperhatikan dari atap!'],
      ['Kunci tembaga terakhir jatuh ke tanganku.', 'Kasus ini akan berakhir sebelum fajar menyingsing.'],
    ],
  },
  'jade-immortal': {
    bg: '#0C1615',
    panelBg: '#132422',
    accent: '#10B981',
    secondary: '#FBBF24',
    ink: '#ECFDF5',
    title: 'Jade Immortal Chronicles',
    heroName: 'Lin Wei',
    setting: 'Puncak Kabut Zamrud',
    lines: [
      ['Energi spiritual di Puncak Zamrud bergejolak tidak wajar.', 'Kitab Pedang Sembilan Langit telah terbuka.'],
      ['Tiga tetua sekte menunggu di balik awan pagi.', 'Langkah ringan menapaki tebing tanpa suara.'],
      ['Pedang Giok bersinar membelah arus qi emas.', 'Satu tebasan cukup meruntuhkan formasi ilusi!'],
      ['Langit terbuka, memperlihatkan jalan menuju alam keabadian.', 'Perjalanan kultivasi baru melangkah ke tahap berikutnya.'],
    ],
  },
  'starlight-atelier': {
    bg: '#0E1224',
    panelBg: '#171D38',
    accent: '#818CF8',
    secondary: '#FCD34D',
    ink: '#EEF2FF',
    title: 'Starlight Atelier',
    heroName: 'Hana',
    setting: 'Observatorium Atap Kayu',
    lines: [
      ['Malam ini langit begitu jernih di atas kota pelabuhan.', 'Astrolab kuningan peninggalan kakek mulai berputar.'],
      ['Lihat peta rasi bintang ini—ada satu titik cahaya baru.', 'Apakah itu komet yang diceritakan dalam jurnal lama?'],
      ['Lentera hangat menyinari catatan sketsa di meja kerja.', 'Setiap bintang menyimpan cerita yang menunggu dibaca.'],
      ['Cahaya bulan sabit memantul di lensa teleskop.', 'Besok kita akan memetakan konstelasi selatan bersama!'],
    ],
  },
  'iron-vanguard': {
    bg: '#0D1014',
    panelBg: '#161B22',
    accent: '#F59E0B',
    secondary: '#38BDF8',
    ink: '#F1F5F9',
    title: 'Iron Vanguard Zero',
    heroName: 'Sora',
    setting: 'Hanggar Orbital Sektor 09',
    lines: [
      ['Peringatan: sinyal anomali terdeteksi di orbit rendah.', 'Unit Vanguard-07 siap diluncurkan dari dek basah.'],
      ['Sinkronisasi kokpit mencapai sembilan puluh delapan persen.', 'Semua thruster aktif—tahan guncangan peluncuran!'],
      ['Rudal pencegat melesat menembus badai ion.', 'Lindungi koloni sipil dengan segala cara.'],
      ['Radar kembali bersih setelah gelombang pertama dipukul mundur.', 'Tetap siaga—armada induk musuh masih bersembunyi.'],
    ],
  },
  'velvet-nocturne': {
    bg: '#130E18',
    panelBg: '#1E1527',
    accent: '#EC4899',
    secondary: '#C084FC',
    ink: '#FDF2F8',
    title: 'Velvet Nocturne',
    heroName: 'Clara',
    setting: 'Gedung Opera Tengah Malam',
    lines: [
      ['Surat bersegel lilin merah itu tiba tepat sebelum tirai dibuka.', 'Siapa penulis melodi rahasia di balik panggung?'],
      ['Lampu gantung kristal meredup perlahan di aula utama.', 'Nada biola itu terdengar familier dari sepuluh tahun lalu.'],
      ['Langkah pelan bergema di koridor beludru lantai tiga.', 'Jangan percaya siapa pun di dalam jamuan malam ini.'],
      ['Di balik topeng perak, kebenaran akhirnya mulai terungkap.', 'Babak kedua opera baru saja dimulai.'],
    ],
  },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderDemoCoverSvg(slug: string): string {
  const theme = COMIC_THEMES[slug] ?? COMIC_THEMES['velvet-nocturne'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.bg}" />
      <stop offset="55%" stop-color="${theme.panelBg}" />
      <stop offset="100%" stop-color="#09070D" />
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="32%" r="55%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.45" />
      <stop offset="100%" stop-color="${theme.bg}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="600" height="800" fill="url(#bgGrad)" />
  <rect width="600" height="800" fill="url(#glow)" />
  <!-- Opera Arch & Chandelier Silhouette -->
  <path d="M70 760 L70 250 Q300 40 530 250 L530 760 Z" fill="none" stroke="${theme.accent}" stroke-opacity="0.35" stroke-width="3" />
  <path d="M105 760 L105 270 Q300 95 495 270 L495 760 Z" fill="${theme.bg}" fill-opacity="0.65" stroke="${theme.secondary}" stroke-opacity="0.25" stroke-width="1.5" />
  <!-- Moon & Mask Motif -->
  <circle cx="300" cy="245" r="95" fill="${theme.accent}" fill-opacity="0.16" stroke="${theme.secondary}" stroke-opacity="0.4" stroke-width="2" />
  <path d="M230 245 Q300 185 370 245 Q340 285 300 272 Q260 285 230 245 Z" fill="${theme.ink}" fill-opacity="0.92" />
  <ellipse cx="272" cy="243" rx="14" ry="7" fill="${theme.bg}" />
  <ellipse cx="328" cy="243" rx="14" ry="7" fill="${theme.bg}" />
  <!-- Flowing Velvet Ribbons -->
  <path d="M80 540 C200 450, 390 610, 520 490" fill="none" stroke="${theme.accent}" stroke-width="4" stroke-opacity="0.7" />
  <path d="M60 580 C210 490, 380 650, 540 535" fill="none" stroke="${theme.secondary}" stroke-width="2" stroke-opacity="0.45" />
  <!-- Musical Staff Accent -->
  <g stroke="${theme.ink}" stroke-opacity="0.14" stroke-width="1">
    <line x1="90" y1="640" x2="510" y2="640" />
    <line x1="90" y1="654" x2="510" y2="654" />
    <line x1="90" y1="668" x2="510" y2="668" />
    <line x1="90" y1="682" x2="510" y2="682" />
  </g>
  <rect x="28" y="28" width="544" height="744" fill="none" stroke="${theme.ink}" stroke-opacity="0.14" stroke-width="1.5" />
</svg>`;
}

export function renderDemoComicPageSvg(
  slug: string,
  chapterNum: number,
  pageNum: number,
): string {
  const theme = COMIC_THEMES[slug] ?? COMIC_THEMES['crimson-eclipse'];
  const linePair = theme.lines[(pageNum - 1) % theme.lines.length] ?? theme.lines[0];
  const captionText = escapeXml(linePair[0] ?? '');
  const dialogueText = escapeXml(linePair[1] ?? '');
  const titleText = escapeXml(theme.title);
  const settingText = escapeXml(theme.setting);
  const heroText = escapeXml(theme.heroName);
  const sfxList = ['SWOOSH!!', 'KLANG!!', 'WHOOSH!!', 'BOOM!!', 'SHING!!'];
  const sfx = sfxList[(chapterNum + pageNum) % sfxList.length];

  // Dynamic visual variety per page
  const tilt = pageNum % 2 === 0 ? 18 : -18;
  const sunX = 220 + ((pageNum * 130) % 420);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 1280" width="860" height="1280">
  <defs>
    <linearGradient id="pageBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${theme.bg}" />
      <stop offset="100%" stop-color="#07080C" />
    </linearGradient>
    <linearGradient id="skyGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.panelBg}" />
      <stop offset="100%" stop-color="${theme.bg}" />
    </linearGradient>
    <radialGradient id="focalGlow" cx="50%" cy="45%" r="55%">
      <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.42" />
      <stop offset="100%" stop-color="${theme.bg}" stop-opacity="0" />
    </radialGradient>
    <pattern id="halftone" width="12" height="12" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.2" fill="${theme.ink}" fill-opacity="0.07" />
    </pattern>
  </defs>

  <rect width="860" height="1280" fill="url(#pageBg)" />

  <!-- Top Editorial Strip -->
  <text x="36" y="34" fill="${theme.ink}" fill-opacity="0.55" font-family="sans-serif" font-size="13" font-weight="600" letter-spacing="1.5">${titleText.toUpperCase()} — CHAPTER ${chapterNum}</text>
  <text x="824" y="34" text-anchor="end" fill="${theme.accent}" font-family="monospace" font-size="13" font-weight="700">HALAMAN ${String(pageNum).padStart(2, '0')}</text>

  <!-- PANEL 1: Wide Establishing Shot -->
  <g>
    <rect x="36" y="52" width="788" height="390" rx="4" fill="url(#skyGrad)" stroke="${theme.ink}" stroke-opacity="0.22" stroke-width="2.5" />
    <rect x="36" y="52" width="788" height="390" fill="url(#halftone)" />
    <circle cx="${sunX}" cy="175" r="78" fill="${theme.accent}" fill-opacity="0.25" />
    <circle cx="${sunX}" cy="175" r="52" fill="${theme.accent}" fill-opacity="0.72" />
    <!-- Layered Landscape / Skyline Silhouettes -->
    <path d="M36 360 L140 275 L235 320 L350 220 L485 310 L615 245 L740 315 L824 275 L824 442 L36 442 Z" fill="#0B0C12" fill-opacity="0.88" />
    <path d="M36 395 L180 345 L330 385 L520 330 L690 380 L824 355 L824 442 L36 442 Z" fill="#06070B" />
    <!-- Atmospheric Speed Lines -->
    <g stroke="${theme.secondary}" stroke-opacity="0.22" stroke-width="1.5">
      <line x1="60" y1="88" x2="290" y2="112" />
      <line x1="560" y1="95" x2="800" y2="128" />
      <line x1="80" y1="145" x2="220" y2="160" />
    </g>
    <!-- Narration Box -->
    <rect x="58" y="74" width="460" height="58" rx="3" fill="#090A0F" fill-opacity="0.92" stroke="${theme.accent}" stroke-width="1.5" />
    <text x="74" y="98" fill="${theme.secondary}" font-family="sans-serif" font-size="11" font-weight="700" letter-spacing="1.2">${settingText.toUpperCase()}</text>
    <text x="74" y="120" fill="${theme.ink}" font-family="sans-serif" font-size="15" font-weight="500">${captionText}</text>
  </g>

  <!-- PANEL 2 (Left): Dramatic Character Silhouette -->
  <g>
    <rect x="36" y="464" width="382" height="390" rx="4" fill="${theme.panelBg}" stroke="${theme.ink}" stroke-opacity="0.22" stroke-width="2.5" />
    <rect x="36" y="464" width="382" height="390" fill="url(#focalGlow)" />
    <!-- Dynamic Action Slash -->
    <polygon points="36,690 418,520 418,575 36,745" fill="${theme.accent}" fill-opacity="0.24" />
    <line x1="52" y1="730" x2="402" y2="540" stroke="${theme.secondary}" stroke-width="3" stroke-opacity="0.85" />
    <!-- Stylized Protagonist Silhouette -->
    <circle cx="225" cy="600" r="34" fill="#0B0C10" stroke="${theme.ink}" stroke-opacity="0.45" stroke-width="2" />
    <path d="M148 852 L175 660 Q225 632 275 660 L306 852 Z" fill="#0B0C10" stroke="${theme.accent}" stroke-opacity="0.5" stroke-width="2" />
    <!-- Flowing Cape -->
    <path d="M175 668 C115 700, 95 775, 78 848 L160 852 Z" fill="${theme.accent}" fill-opacity="0.55" />
    <text x="58" y="498" fill="${theme.ink}" fill-opacity="0.6" font-family="sans-serif" font-size="12" font-weight="700" letter-spacing="1">${heroText.toUpperCase()}</text>
  </g>

  <!-- PANEL 3 (Right): Action Close-Up + Speech Bubble -->
  <g>
    <rect x="442" y="464" width="382" height="390" rx="4" fill="#12141E" stroke="${theme.ink}" stroke-opacity="0.22" stroke-width="2.5" />
    <rect x="442" y="464" width="382" height="390" fill="url(#halftone)" />
    <!-- Radial Speed Lines -->
    <g stroke="${theme.ink}" stroke-opacity="0.16" stroke-width="2">
      <line x1="633" y1="659" x2="442" y2="464" />
      <line x1="633" y1="659" x2="824" y2="464" />
      <line x1="633" y1="659" x2="824" y2="620" />
      <line x1="633" y1="659" x2="442" y2="780" />
      <line x1="633" y1="659" x2="824" y2="854" />
      <line x1="633" y1="659" x2="540" y2="854" />
    </g>
    <!-- Impact Starburst -->
    <circle cx="633" cy="670" r="68" fill="${theme.accent}" fill-opacity="0.28" />
    <text x="633" y="684" text-anchor="middle" transform="rotate(${tilt} 633 670)" fill="${theme.secondary}" font-family="sans-serif" font-size="38" font-weight="800" letter-spacing="2">${sfx}</text>
    <!-- Crisp Comic Speech Bubble -->
    <rect x="468" y="492" width="330" height="82" rx="18" fill="#F8FAFC" />
    <polygon points="565,574 590,574 548,608" fill="#F8FAFC" />
    <text x="488" y="528" fill="#0F172A" font-family="sans-serif" font-size="14" font-weight="700">${heroText}:</text>
    <text x="488" y="552" fill="#1E293B" font-family="sans-serif" font-size="13.5" font-weight="500">${dialogueText.slice(0, 44)}</text>
  </g>

  <!-- PANEL 4: Full-Width Cliffhanger Footer Panel -->
  <g>
    <rect x="36" y="876" width="788" height="340" rx="4" fill="${theme.panelBg}" stroke="${theme.ink}" stroke-opacity="0.24" stroke-width="2.5" />
    <rect x="36" y="876" width="788" height="340" fill="url(#focalGlow)" />
    <path d="M36 1120 Q280 990 520 1095 T824 1030 L824 1216 L36 1216 Z" fill="#090A0F" fill-opacity="0.92" />
    <!-- Glowing Energy Arc -->
    <path d="M80 1165 C270 960, 560 940, 780 1130" fill="none" stroke="${theme.accent}" stroke-width="5" stroke-opacity="0.85" />
    <path d="M110 1185 C300 995, 550 975, 760 1150" fill="none" stroke="${theme.secondary}" stroke-width="2" stroke-opacity="0.65" />
    <!-- Dramatic Dialogue Caption -->
    <rect x="76" y="914" width="708" height="62" rx="3" fill="#0B0C10" fill-opacity="0.88" stroke="${theme.ink}" stroke-opacity="0.18" stroke-width="1.5" />
    <text x="430" y="951" text-anchor="middle" fill="${theme.ink}" font-family="sans-serif" font-size="17" font-weight="600">"${dialogueText}"</text>
    <text x="794" y="1194" text-anchor="end" fill="${theme.ink}" fill-opacity="0.5" font-family="monospace" font-size="12">MANGATOON ORIGINAL DEMO — CH.${chapterNum} / P.${pageNum}</text>
  </g>
</svg>`;
}
