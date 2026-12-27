import { memo } from 'react';
import {
  FolderPlus,
  Home,
  Library,
  ListMusic,
  Search,
  Settings,
  Upload,
} from 'lucide-react';
import type { NavSection } from '../types/media';
import { VybeLogo } from './VybeLogo';

interface NavigationShellProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onImportAudio: () => void;
  onScanFolder: () => void;
  trackCount: number;
  playlistCount: number;
  videoCount: number;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const DesktopSidebar = memo(function DesktopSidebar({
  activeSection,
  onNavigate,
  onImportAudio,
  onScanFolder,
  trackCount,
  playlistCount,
  videoCount,
}: NavigationShellProps) {
  return (
    <aside
      aria-label="Primary navigation"
      className="hidden lg:flex flex-col w-60 shrink-0 h-full vybe-surface border-r vybe-border select-none"
    >
      <div className="px-6 pb-5 pt-safe-sidebar">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)] rounded-lg"
          aria-label="VYBE Home"
        >
          <VybeLogo />
        </button>
      </div>

      <nav className="flex-1 px-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)] ${
                active
                  ? 'bg-[var(--vybe-accent-soft)] text-[var(--vybe-accent)] font-semibold'
                  : 'text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-elevated)]'
              }`}
            >
              <Icon className="w-[19px] h-[19px] shrink-0" strokeWidth={active ? 2.25 : 1.85} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t vybe-border space-y-2.5 pb-safe-sidebar">
        <button
          type="button"
          onClick={onImportAudio}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-transform duration-150 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--vybe-accent)]"
          style={{
            backgroundColor: 'var(--vybe-accent)',
            color: 'var(--vybe-accent-fg)',
          }}
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>Import Media</span>
        </button>

        <button
          type="button"
          onClick={onScanFolder}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-medium text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] bg-[var(--vybe-surface-elevated)] hover:bg-[var(--vybe-surface-hover)] transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vybe-accent)]"
        >
          <FolderPlus className="w-3.5 h-3.5 shrink-0" />
          <span>Scan Local Folder</span>
        </button>

        <p className="pt-1 text-center text-[11px] text-[var(--vybe-text-muted)] tabular-nums">
          {trackCount} {trackCount === 1 ? 'track' : 'tracks'} · {videoCount} {videoCount === 1 ? 'video' : 'videos'} · {playlistCount} {playlistCount === 1 ? 'playlist' : 'playlists'}
        </p>
      </div>
    </aside>
  );
});

interface MobileBottomNavProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
}

export const MobileBottomNav = memo(function MobileBottomNav({ activeSection, onNavigate }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden shrink-0 w-full z-40 vybe-glass border-t vybe-border pb-safe px-safe"
    >
      <div className="grid grid-cols-5 h-14 items-center">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center min-h-[44px] gap-1 transition-colors duration-150 focus-visible:outline-none ${
                active
                  ? 'text-[var(--vybe-accent)]'
                  : 'text-[var(--vybe-text-muted)] hover:text-[var(--vybe-text)]'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2.3 : 1.75} />
              <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});
