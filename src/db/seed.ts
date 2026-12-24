import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  chapterPages,
  chapters,
  genres,
  mangaGenres,
  mangas,
} from './schema.ts';
import { isStrictDatabaseRequired } from '../utils/dbGuard.ts';

let seedPromise: Promise<void> | null = null;
let seeded = false;

export const INITIAL_GENRES = [
  { name: 'Action', slug: 'action', description: 'Pertarungan intens, seni bela diri, dan konflik berskala besar.' },
  { name: 'Fantasy', slug: 'fantasy', description: 'Dunia sihir, kerajaan kuno, dan makhluk mitologi.' },
  { name: 'Mystery', slug: 'mystery', description: 'Teka-teki kriminal, investigasi detektif, dan konspirasi gelap.' },
  { name: 'Science Fiction', slug: 'science-fiction', description: 'Teknologi futuristik, mecha orbital, dan eksplorasi antariksa.' },
  { name: 'Martial Arts', slug: 'martial-arts', description: 'Kultivasi energi spiritual, sekte pendekar, dan jurus pedang.' },
  { name: 'Drama', slug: 'drama', description: 'Konflik emosional mendalam dan dinamika karakter yang kuat.' },
  { name: 'Adventure', slug: 'adventure', description: 'Perjalanan melintasi wilayah tak dikenal dan penemuan baru.' },
  { name: 'Slice of Life', slug: 'slice-of-life', description: 'Kisah hangat keseharian dengan nuansa menenangkan.' },
  { name: 'Romance', slug: 'romance', description: 'Kisah asmara penuh intrik, ketegangan, dan kedekatan batin.' },
  { name: 'Supernatural', slug: 'supernatural', description: 'Kekuatan di luar nalar, segel kuno, dan fenomena misterius.' },
];

export const INITIAL_MANGAS = [
  {
    title: 'Crimson Eclipse',
    slug: 'crimson-eclipse',
    alternativeTitle: 'Gerhana Merah Obsidian',
    synopsis:
      'Ketika gerhana merah membangkitkan kembali pasukan bayangan di Benteng Obsidian, Kaelen—mantan ksatria penjaga gerbang yang diasingkan—harus mengangkat bilah terkutuknya untuk menyegel celah dunia sebelum seluruh kerajaan tenggelam dalam malam abadi.',
    type: 'Manhwa',
    author: 'Seo Jin-Woo',
    artist: 'Han Min-Kyu',
    status: 'Ongoing',
    coverUrl: '/src/assets/images/cover_crimson_eclipse_1798055444551.jpg',
    bannerUrl: '/src/assets/images/hero_crimson_eclipse_1798055444267.jpg',
    rating: 4.9,
    viewsCount: 248900,
    isFeatured: true,
    isRecommended: true,
    genreSlugs: ['action', 'fantasy', 'supernatural'],
    chapters: [
      { number: 1, title: 'Malam Ketika Gerhana Kembali', daysAgo: 21 },
      { number: 2, title: 'Bilah di Jembatan Obsidian', daysAgo: 14 },
      { number: 3, title: 'Sumpah Penjaga Gerbang', daysAgo: 7 },
      { number: 4, title: 'Api Merah di Menara Utara', daysAgo: 1 },
    ],
  },
  {
    title: 'Tokyo Clockwork',
    slug: 'tokyo-clockwork',
    alternativeTitle: 'Tokei no Shinjuku',
    synopsis:
      'Di distrik Neo-Meiji yang digerakkan oleh menara roda gigi raksasa, detektif muda Renji menyelidiki serangkaian kasus hilangnya waktu tepat pukul 02.14 dini hari—membawanya langsung ke jantung rahasia Sindikat Kronos.',
    type: 'Manga',
    author: 'Kenji Takahashi',
    artist: 'Kenji Takahashi',
    status: 'Ongoing',
    coverUrl: '/src/assets/images/cover_tokyo_clockwork_1798055444382.jpg',
    bannerUrl: null,
    rating: 4.8,
    viewsCount: 192400,
    isFeatured: false,
    isRecommended: true,
    genreSlugs: ['mystery', 'drama', 'supernatural'],
    chapters: [
      { number: 1, title: 'Pukul 02.14 di Gang Lentera', daysAgo: 18 },
      { number: 2, title: 'Roda Gigi Kuningan', daysAgo: 10 },
      { number: 3, title: 'Saksi di Atas Menara Jam', daysAgo: 2 },
    ],
  },
  {
    title: 'Jade Immortal Chronicles',
    slug: 'jade-immortal',
    alternativeTitle: 'Legenda Pendekar Giok Abadi',
    synopsis:
      'Lin Wei, murid termuda dari Lembah Kabut Zamrud, secara tak terduga mewarisi Kitab Pedang Sembilan Langit. Ia harus menembus sembilan tingkatan kultivasi demi melindungi sektenya dari perebutan pusaka kuno.',
    type: 'Manhua',
    author: 'Chen Yu-Long',
    artist: 'Studio Qingfeng',
    status: 'Ongoing',
    coverUrl: '/src/assets/images/cover_jade_immortal_1798055444226.jpg',
    bannerUrl: null,
    rating: 4.7,
    viewsCount: 165300,
    isFeatured: false,
    isRecommended: true,
    genreSlugs: ['martial-arts', 'action', 'adventure'],
    chapters: [
      { number: 1, title: 'Kebangkitan Energi Zamrud', daysAgo: 20 },
      { number: 2, title: 'Ujian Tiga Tetua Sekte', daysAgo: 12 },
      { number: 3, title: 'Tebasan Qi Sembilan Langit', daysAgo: 3 },
    ],
  },
  {
    title: 'Starlight Atelier',
    slug: 'starlight-atelier',
    alternativeTitle: 'Atelier Langit Bintang',
    synopsis:
      'Hana mewarisi observatorium atap kayu milik kakeknya di sebuah kota pelabuhan tenang. Dengan astrolab kuningan dan sketsa tangan, ia memetakan rasi bintang sambil mendengarkan cerita warga yang datang mencari harapan.',
    type: 'Manga',
    author: 'Aoi Mizuki',
    artist: 'Aoi Mizuki',
    status: 'Completed',
    coverUrl: '/src/assets/images/cover_starlight_atelier_1798055443822.jpg',
    bannerUrl: null,
    rating: 4.9,
    viewsCount: 141800,
    isFeatured: false,
    isRecommended: true,
    genreSlugs: ['slice-of-life', 'fantasy', 'drama'],
    chapters: [
      { number: 1, title: 'Astrolab di Loteng Kayu', daysAgo: 35 },
      { number: 2, title: 'Peta Konstelasi Selatan', daysAgo: 28 },
      { number: 3, title: 'Komet di Atas Pelabuhan', daysAgo: 15 },
    ],
  },
  {
    title: 'Iron Vanguard Zero',
    slug: 'iron-vanguard',
    alternativeTitle: 'Garda Besi Sektor 09',
    synopsis:
      'Saat badai ion memutus komunikasi koloni luar angkasa, pilot uji coba Sora harus mengemudikan prototipe unit mekanis Vanguard-07 untuk menangkis armada misterius sebelum perisai orbital runtuh sepenuhnya.',
    type: 'Manhwa',
    author: 'Park Dae-Hyun',
    artist: 'Kim Ji-Hoon',
    status: 'Ongoing',
    coverUrl: '/src/assets/images/cover_iron_vanguard_1798055444650.jpg',
    bannerUrl: null,
    rating: 4.6,
    viewsCount: 178500,
    isFeatured: false,
    isRecommended: false,
    genreSlugs: ['science-fiction', 'action', 'adventure'],
    chapters: [
      { number: 1, title: 'Anomali Orbit Rendah', daysAgo: 16 },
      { number: 2, title: 'Sinkronisasi 98 Persen', daysAgo: 8 },
      { number: 3, title: 'Pertahanan Hanggar Sektor 09', daysAgo: 1 },
    ],
  },
  {
    title: 'Velvet Nocturne',
    slug: 'velvet-nocturne',
    alternativeTitle: 'Nokturn Beludru Tengah Malam',
    synopsis:
      'Clara, seorang pemain biola muda berbakat, menerima undangan bersegel lilin merah menuju Gedung Opera Tengah Malam—tempat melodi rahasia dari sepuluh tahun lalu menyimpan misteri hilangnya sang maestro.',
    type: 'Manhwa',
    author: 'Yoon Seo-Yeon',
    artist: 'Lee Ha-Rin',
    status: 'Completed',
    coverUrl: '/api/demo-pages/velvet-nocturne/cover.svg',
    bannerUrl: null,
    rating: 4.7,
    viewsCount: 118900,
    isFeatured: false,
    isRecommended: true,
    genreSlugs: ['romance', 'mystery', 'drama'],
    chapters: [
      { number: 1, title: 'Surat Bersegel Lilin Merah', daysAgo: 30 },
      { number: 2, title: 'Melodi di Koridor Beludru', daysAgo: 22 },
      { number: 3, title: 'Di Balik Topeng Perak', daysAgo: 9 },
    ],
  },
];

async function runSeed(): Promise<void> {
  const [{ value: mangaCount }] = await db.select({ value: count() }).from(mangas);
  if (mangaCount > 0) {
    seeded = true;
    return;
  }

  // 1. Insert Genres
  const genreMap = new Map<string, number>();
  for (const g of INITIAL_GENRES) {
    const [existing] = await db.select().from(genres).where(eq(genres.slug, g.slug)).limit(1);
    if (existing) {
      genreMap.set(g.slug, existing.id);
    } else {
      const [inserted] = await db.insert(genres).values(g).returning();
      if (inserted) genreMap.set(g.slug, inserted.id);
    }
  }

  // 2. Insert Mangas, Genre Relations, Chapters, and Chapter Pages
  for (const m of INITIAL_MANGAS) {
    const [insertedManga] = await db
      .insert(mangas)
      .values({
        title: m.title,
        slug: m.slug,
        alternativeTitle: m.alternativeTitle,
        synopsis: m.synopsis,
        type: m.type,
        author: m.author,
        artist: m.artist,
        status: m.status,
        coverUrl: m.coverUrl,
        bannerUrl: m.bannerUrl,
        rating: m.rating,
        viewsCount: m.viewsCount,
        isFeatured: m.isFeatured,
        isRecommended: m.isRecommended,
        isDemo: true,
        isPublished: true,
        sourceProvider: 'demo_seed',
        externalId: m.slug,
        attribution: 'Konten demo orisinal MangaToon.',
        importStatus: 'APPROVED',
      })
      .returning();

    if (!insertedManga) continue;

    for (const gSlug of m.genreSlugs) {
      const gid = genreMap.get(gSlug);
      if (gid) {
        await db
          .insert(mangaGenres)
          .values({ mangaId: insertedManga.id, genreId: gid })
          .onConflictDoNothing();
      }
    }

    for (const ch of m.chapters) {
      const publishedAt = new Date(Date.now() - ch.daysAgo * 24 * 60 * 60 * 1000);
      const [insertedChapter] = await db
        .insert(chapters)
        .values({
          mangaId: insertedManga.id,
          chapterNumber: ch.number,
          title: ch.title,
          publishedAt,
          viewsCount: Math.floor(m.viewsCount / (m.chapters.length + 1)),
        })
        .returning();

      if (!insertedChapter) continue;

      const pagesToInsert = [1, 2, 3, 4].map((pageNum) => ({
        chapterId: insertedChapter.id,
        pageNumber: pageNum,
        imageUrl: `/api/demo-pages/${m.slug}/${ch.number}/${pageNum}.svg`,
        caption: `${m.title} — Chapter ${ch.number}, Halaman ${pageNum}`,
      }));

      await db.insert(chapterPages).values(pagesToInsert);
    }
  }

  // 3. Initial Activity Log entry
  await db.insert(activityLogs).values([
    {
      actorId: null,
      actorName: 'System Seed',
      action: 'SEED',
      entityType: 'CATALOG',
      entityName: '6 Komik Demo & 10 Genre Awal',
    },
  ]);

  seeded = true;
}

export async function ensureSeeded(): Promise<void> {
  if (seeded) return;
  // Never auto-seed demo comics in production, staging, preview, or Vercel deployments.
  // Demo seeding only runs when explicitly opted in via ALLOW_DEMO_SEED=true in local dev.
  const allowDemoSeed = (process.env['ALLOW_DEMO_SEED'] || '').trim().toLowerCase() === 'true';
  if (isStrictDatabaseRequired(process.env) || !allowDemoSeed) {
    seeded = true;
    return;
  }
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}
