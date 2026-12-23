import { useCallback, useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { ExplorePage } from './pages/ExplorePage';
import { GenresPage } from './pages/GenresPage';
import { ComicDetailPage } from './pages/ComicDetailPage';
import { ReaderPage } from './pages/ReaderPage';
import { LibraryPage } from './pages/LibraryPage';
import { ProfilePage } from './pages/ProfilePage';
import { AuthPage } from './pages/AuthPage';
import { AdminDashboard } from './pages/AdminDashboard';

function getCurrentLocation() {
  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

function AppShell() {
  const [loc, setLoc] = useState(getCurrentLocation);

  const navigate = useCallback((path: string) => {
    const [rawPath, rawSearch] = path.split('?');
    const pathname = rawPath || '/';
    const search = rawSearch ? `?${rawSearch}` : '';
    const nextUrl = `${pathname}${search}`;
    if (window.location.pathname + window.location.search !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setLoc({ pathname, search });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setLoc(getCurrentLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const { pathname, search } = loc;

  // Separate Admin Dashboard layout
  if (pathname.startsWith('/admin')) {
    return <AdminDashboard onNavigate={navigate} />;
  }

  // Distraction-free Comic Reader layout
  const readMatch = pathname.match(/^\/read\/([^/]+)\/(\d+)$/);
  if (readMatch) {
    const slug = decodeURIComponent(readMatch[1]);
    const chapterId = Number.parseInt(readMatch[2], 10);
    return <ReaderPage slug={slug} chapterId={chapterId} onNavigate={navigate} />;
  }

  // Standard User Site layout
  const comicMatch = pathname.match(/^\/comic\/([^/]+)$/);
  const fullPath = `${pathname}${search}`;

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0C10] text-[#F4F4F6]">
      <Navbar currentPath={fullPath} onNavigate={navigate} />
      <div className="flex-1">
        {pathname === '/' && <HomePage onNavigate={navigate} />}
        {pathname === '/explore' && <ExplorePage queryString={search} onNavigate={navigate} />}
        {pathname === '/genres' && <GenresPage onNavigate={navigate} />}
        {comicMatch && (
          <ComicDetailPage slug={decodeURIComponent(comicMatch[1])} onNavigate={navigate} />
        )}
        {pathname === '/library' && <LibraryPage onNavigate={navigate} />}
        {pathname === '/profile' && <ProfilePage onNavigate={navigate} />}
        {pathname === '/auth' && <AuthPage onNavigate={navigate} />}
        {pathname !== '/' &&
          pathname !== '/explore' &&
          pathname !== '/genres' &&
          !comicMatch &&
          pathname !== '/library' &&
          pathname !== '/profile' &&
          pathname !== '/auth' && <HomePage onNavigate={navigate} />}
      </div>
      <Footer onNavigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ToastProvider>
  );
}
