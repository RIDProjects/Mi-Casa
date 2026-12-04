import React, { createContext, useContext, useRef } from 'react';
import Sidebar from './Sidebar';
import { useAuthStore } from '../../store/auth.store';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import toast from 'react-hot-toast';
import { enhanceTables } from '../../lib/tableEnhancer';
import { revealOnScroll } from '../../lib/scrollReveal';
import { isModuleVisible, moduleKeyForPath } from '../../lib/editions';
import CountryDialog from './CountryDialog';

/**
 * The shell (sidebar + top bar + auth guard) lives once in _app, so it persists across navigations:
 * no sidebar flicker, no lost scroll, and only the page content transitions. Pages still wrap
 * themselves in <Layout>; inside the shell that wrapper is a pass-through.
 */
const ShellContext = createContext(false);

export default function Layout({ children }: { children: React.ReactNode }) {
  const inShell = useContext(ShellContext);
  return inShell ? <>{children}</> : <AppShell>{children}</AppShell>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isAdminGlobal, user } = useAuthStore();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isAdminRoute = router.pathname.startsWith('/admin');
  const isAdmin = isAdminGlobal();
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isAuthenticated) router.replace('/login');
  }, [isAuthenticated, router]);

  useEffect(() => {
    if (isAuthenticated && isAdminRoute && !isAdmin) {
      toast.error('No tienes permisos para acceder a esa sección');
      router.replace('/dashboard');
    }
  }, [isAuthenticated, isAdminRoute, isAdmin, router]);

  // Pages hidden for the user's edition are not reachable by URL either.
  const hiddenForEdition = !isModuleVisible(moduleKeyForPath(router.pathname) ?? undefined, user?.modules);
  useEffect(() => {
    if (isAuthenticated && hiddenForEdition) router.replace('/dashboard');
  }, [isAuthenticated, hiddenForEdition, router]);

  // Blocks below the fold ease in the first time they scroll into view
  useEffect(() => revealOnScroll(pageRef.current), [router.pathname]);

  // Tables are rendered by many pages (and re-rendered after data loads): enhance them centrally.
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => enhanceTables(document));
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);

  if (!isAuthenticated || (isAdminRoute && !isAdmin)) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-surface">
        <div className="text-on-surface-variant text-body-small font-body-small">Redirigiendo...</div>
      </div>
    );
  }

  return (
    <div className="app-bg flex min-h-screen text-on-surface">
      <CountryDialog />
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="relative z-[1] flex-1 flex flex-col overflow-hidden">
        {/* Mobile top bar */}
        <div className="md:hidden sticky top-0 z-30 flex items-center gap-3 px-4 h-14 bg-surface-container-lowest/90 dark:bg-surface-container-low/90 backdrop-blur border-b border-border-light flex-shrink-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 text-on-surface-variant hover:text-on-surface transition-colors active:scale-95"
            aria-label="Abrir menú"
          >
            <Menu size={20} />
          </button>
          <span className="text-[16px] font-extrabold text-primary tracking-tight leading-none">
            Mi Casa Pro
          </span>
        </div>
        <main className="flex-1 overflow-auto">
          {/* Keyed by route so the entrance animation replays on every navigation */}
          <div ref={pageRef} key={router.pathname} className="page-enter mx-auto w-full max-w-[1400px] p-4 sm:p-6 lg:p-10">
            <ShellContext.Provider value>{hiddenForEdition ? null : children}</ShellContext.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}
