interface FooterProps {
  onNavigate: (path: string) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="mt-20 border-t border-white/[0.08] bg-[#0D0F15]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-5 space-y-3">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="font-display text-xl font-bold tracking-tight text-white inline-block"
            >
              Manga<span className="text-[#E11D48]">Toon</span>
            </a>
            <p className="text-sm leading-relaxed text-[#9EA4B4] max-w-sm">
              Platform membaca komik digital modern untuk menikmati koleksi Manga, Manhwa, dan
              Manhua pilihan dengan pengalaman baca vertikal yang nyaman di desktop maupun ponsel.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h2 className="text-sm font-semibold text-white">Jelajahi</h2>
            <ul className="space-y-2 text-sm text-[#9EA4B4]">
              <li>
                <a
                  href="/explore"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/explore');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Semua Komik
                </a>
              </li>
              <li>
                <a
                  href="/explore?type=Manga"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/explore?type=Manga');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Koleksi Manga
                </a>
              </li>
              <li>
                <a
                  href="/explore?type=Manhwa"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/explore?type=Manhwa');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Koleksi Manhwa
                </a>
              </li>
              <li>
                <a
                  href="/explore?type=Manhua"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/explore?type=Manhua');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Koleksi Manhua
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h2 className="text-sm font-semibold text-white">Akun & Perpustakaan</h2>
            <ul className="space-y-2 text-sm text-[#9EA4B4]">
              <li>
                <a
                  href="/library"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/library');
                  }}
                  className="hover:text-white transition-colors"
                >
                  My Library (Bookmark)
                </a>
              </li>
              <li>
                <a
                  href="/auth"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/auth');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Masuk atau Daftar Akun
                </a>
              </li>
              <li>
                <a
                  href="/admin"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/admin');
                  }}
                  className="hover:text-white transition-colors"
                >
                  Portal Administrator
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-white/[0.08] pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} MangaToon Digital Comic Platform. Non-komersial & bebas iklan.</p>
          <p>
            Metadata &amp; cover katalog didukung oleh{' '}
            <a
              href="https://mangadex.org"
              target="_blank"
              rel="noopener noreferrer"
              className="text-zinc-300 hover:text-white underline underline-offset-4"
            >
              MangaDex API
            </a>{' '}
            &amp; koleksi domain publik{' '}
            <a
              href="https://library.si.edu/digital-library/book/denshinkaishuhov14katsa"
              target="_blank"
              rel="noopener noreferrer"
              className="text-zinc-300 hover:text-white underline underline-offset-4"
            >
              Smithsonian Libraries (CC0)
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
