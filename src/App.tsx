import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Navbar, ThemeType } from './components/Navbar';
import { Sidebar, ActiveTab } from './components/Sidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReleaseNotesModal } from './components/ReleaseNotesModal';
import { LoginPage } from './components/login/LoginPage';
import { VideoReportsView } from './components/gallery/VideoReportsView';
import { PodcastReportsView } from './components/podcasts/PodcastReportsView';
import { VideoAnalyticsView } from './components/gallery/VideoAnalyticsView';
import { AuditLogsView, ActiveLogSection } from './components/logs/AuditLogsView';
import { UserProfileSecurityView, ProfileSubTab } from './components/profile/UserProfileSecurityView';
import { SettingsView } from './components/settings/SettingsView';
import { ActiveDirectoryTab } from './components/settings/ActiveDirectoryTab';
import { GeneralSettingsView } from './components/settings/GeneralSettingsView';
import { PanelServicesView } from './components/settings/PanelServicesView';
import { LdapConnectionSettingsView } from './components/settings/LdapConnectionSettingsView';
import { PanelUpdateSettingsView } from './components/settings/PanelUpdateSettingsView';
import { EmailSettingsView } from './components/settings/EmailSettingsView';
import { SslPortSettingsView } from './components/settings/SslPortSettingsView';
import { LogRetentionSettingsView } from './components/settings/LogRetentionSettingsView';
import { PublicGalleryView } from './components/gallery/PublicGalleryView';
import { CategoryNotificationWatcher } from './components/gallery/CategoryNotificationWatcher';
import { FullscreenSharePlayer } from './components/gallery/FullscreenSharePlayer';
import { LiveStreamViewerModal } from './components/gallery/LiveStreamViewerModal';
import { GalleryManagementView } from './components/gallery/GalleryManagementView';
import { VideoSettingsView } from './components/settings/VideoSettingsView';
import { HttpErrorPage, HttpErrorCode } from './components/common/HttpErrorPage';
import { NetworkSocketLoader } from './components/common/NetworkSocketLoader';
import { PodcastPlayerProvider } from './components/podcasts/PodcastPlayerContext';
import { PodcastPlayerDock } from './components/podcasts/PodcastPlayerDock';
import {
  LiveAudioBackgroundProvider,
  LiveAudioFloatingHost,
} from './components/podcasts/LiveAudioBackgroundContext';
import { PodcastManagementView } from './components/podcasts/PodcastManagementView';
import { PodcastAnalyticsView } from './components/podcasts/PodcastAnalyticsView';
import { PodcastSettingsView } from './components/settings/PodcastSettingsView';
import { useLanguage } from './i18n';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UpdateProvider } from './context/UpdateContext';
import { ModalDockProvider } from './context/ModalDockContext';
import { APP_VERSION } from './appVersion';
import {
  ActiveDirectoryConfig,
  PanelGeneralSettings,
} from './types';
import {
  loadActiveDirectoryConfig,
  saveActiveDirectoryConfig,
  syncActiveDirectoryConfigFromDatabase,
  syncAccessPoliciesFromDatabase,
  syncLocalGroupsFromDatabase,
  syncLocalUsersFromDatabase,
  loadGeneralSettings,
  STORAGE_KEYS,
  syncGeneralSettingsFromDatabase,
  isTabAllowed,
} from './services/settingsStorage';
import { fetchVideoReportsStats } from './services/galleryApi';
import { fetchPodcastReportsStats } from './services/podcastApi';
import { updateDocumentFavicon } from './utils/favicon';
import { isUserSuperAdmin } from './utils/rbac';

const THEME_STORAGE_KEY = 'nettopology_theme';
const SIDEBAR_COLLAPSED_KEY = 'basepanel_sidebar_collapsed';
const SIDEBAR_WIDTH_KEY = 'basepanel_sidebar_width_px';

const VALID_TABS: ActiveTab[] = [
  'video-gallery',
  'podcast-gallery',
  'video-analytics',
  'podcast-analytics',
  'video-settings',
  'podcast-settings',
  'video-reports',
  'podcast-reports',
  'logs',
  'profile-security',
  'settings',
  'settings-users',
  'settings-ad',
  'settings-rbac',
  'settings-backup',
  'settings-log-retention',
  'general-settings',
  'settings-services',
  'settings-ldap',
  'settings-update',
  'settings-email',
  'settings-ssl',
];

const KNOWN_ERROR_CODES: HttpErrorCode[] = [400, 401, 403, 404, 408, 429, 500, 502, 503, 504];

function parseAppRoute(pathname: string): { route: 'gallery' | 'login' | 'panel' | 'error'; errorCode: HttpErrorCode } {
  const normalized = (pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (normalized === '/') return { route: 'gallery', errorCode: 404 };
  if (normalized === '/login' || normalized.startsWith('/login/')) return { route: 'login', errorCode: 404 };
  if (normalized === '/panel' || normalized === '/admin') return { route: 'panel', errorCode: 404 };
  const errMatch = normalized.match(/^\/(?:error\/)?(\d{3})$/);
  if (errMatch) {
    const code = Number(errMatch[1]) as HttpErrorCode;
    if (KNOWN_ERROR_CODES.includes(code)) {
      return { route: 'error', errorCode: code };
    }
  }
  return { route: 'error', errorCode: 404 };
}

function readInitialPanelTab(): ActiveTab {
  if (typeof window === 'undefined') return 'video-gallery';
  const raw = (new URLSearchParams(window.location.search).get('tab') || '').trim() as ActiveTab;
  return VALID_TABS.includes(raw) ? raw : 'video-gallery';
}

function getInitialTheme(): ThemeType {
  if (typeof window === 'undefined') return 'light';
  const stored = localStorage.getItem(THEME_STORAGE_KEY) as ThemeType | null;
  if (
    stored &&
    ['obsidian', 'emerald', 'cobalt', 'rose', 'amber', 'light', 'google-dark'].includes(stored)
  ) {
    return stored;
  }
  return 'light';
}

function applyThemeClass(theme: ThemeType) {
  if (typeof document === 'undefined') return;
  const themeClasses = [
    'theme-obsidian',
    'theme-emerald',
    'theme-cobalt',
    'theme-rose',
    'theme-amber',
    'theme-light',
    'theme-google-dark',
  ];
  document.body.classList.remove(...themeClasses);
  document.body.classList.add(`theme-${theme}`);
}

const DEFAULT_GENERAL_SETTINGS: PanelGeneralSettings = {
  panelTitle: 'BasePanel',
  panelSubtitle: 'Enterprise Base Management Panel',
  defaultTheme: 'light',
  defaultLanguage: 'fa',
  logoType: 'default',
  logoPreset: 'shield',
  logoCustomUrl: '',
  faviconType: 'default',
  faviconCustomUrl: '',
} as PanelGeneralSettings;

function MainShell() {
  const { t, isRtl, isEn, setLanguage } = useLanguage();
  const { user, isAuthenticated, isLoading: authLoading, effectivePolicy } = useAuth();
  const isSuperAdmin = isUserSuperAdmin(user, effectivePolicy);

  const [panelTheme, setPanelTheme] = useState<ThemeType>(getInitialTheme);
  const isLightMode = panelTheme === 'light';

  const [generalSettings, setGeneralSettings] = useState<PanelGeneralSettings>(() => ({
    ...DEFAULT_GENERAL_SETTINGS,
    ...loadGeneralSettings(),
  }));
  const [generalSettingsReady, setGeneralSettingsReady] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(
        localStorage.getItem(STORAGE_KEYS.LOGIN_VISUAL_MODE) ||
          localStorage.getItem(STORAGE_KEYS.GENERAL_SETTINGS)
      );
    } catch {
      return false;
    }
  });
  const [adConfig, setAdConfig] = useState<ActiveDirectoryConfig>(() => loadActiveDirectoryConfig());

  const initialRoute = typeof window === 'undefined'
    ? { route: 'gallery' as const, errorCode: 404 as HttpErrorCode }
    : parseAppRoute(window.location.pathname);

  const [publicRoute, setPublicRoute] = useState<'gallery' | 'login' | 'panel' | 'error'>(initialRoute.route);
  const [errorRouteCode, setErrorRouteCode] = useState<HttpErrorCode>(initialRoute.errorCode);
  const [publicGalleryEnabled, setPublicGalleryEnabled] = useState<boolean>(true);
  const [watchVideoId, setWatchVideoId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const id = new URLSearchParams(window.location.search).get('watch');
      return id ? id.trim() : null;
    } catch {
      return null;
    }
  });
  const [watchLiveId, setWatchLiveId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const id = new URLSearchParams(window.location.search).get('live');
      return id ? id.trim() : null;
    } catch {
      return null;
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => readInitialPanelTab());
  const [visitedTabs, setVisitedTabs] = useState<ActiveTab[]>(() => {
    const initial = readInitialPanelTab();
    return initial === 'video-gallery' ? ['video-gallery'] : ['video-gallery', initial];
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  });
  const [sidebarWidthPx, setSidebarWidthPx] = useState<number>(() => {
    if (typeof window === 'undefined') return 256;
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(raw) ? Math.min(600, Math.max(160, raw)) : 256;
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);

  // Video & podcast reports live badge counts
  const [openVideoReportsCount, setOpenVideoReportsCount] = useState(0);
  const [openPodcastReportsCount, setOpenPodcastReportsCount] = useState(0);

  // Profile & Audit initial sub-tab states
  const [profileInitialSubTab, setProfileInitialSubTab] = useState<ProfileSubTab | null>(null);
  const [auditInitialSection, setAuditInitialSection] = useState<ActiveLogSection | null>(null);

  // Apply theme to <body>
  useEffect(() => {
    applyThemeClass(panelTheme);
  }, [panelTheme]);

  // Keep visited tabs tracked for smooth switching
  useEffect(() => {
    setVisitedTabs((prev) => (prev.includes(activeTab) ? prev : [...prev, activeTab]));
  }, [activeTab]);

  // Load general settings (publicly before login too, for branding & login visual)
  const refreshGeneralSettings = useCallback(async () => {
    try {
      const cfg = await syncGeneralSettingsFromDatabase();
      if (cfg && typeof cfg === 'object') {
        const merged = { ...DEFAULT_GENERAL_SETTINGS, ...cfg };
        setGeneralSettings(merged);
        if (merged.panelTitle) {
          document.title = merged.panelTitle;
        }
        updateDocumentFavicon(merged as any);
        if (
          typeof window !== 'undefined' &&
          localStorage.getItem('user_customized_theme') !== 'true' &&
          merged.defaultTheme
        ) {
          setPanelTheme(merged.defaultTheme as ThemeType);
        }
        if (
          typeof window !== 'undefined' &&
          localStorage.getItem('user_customized_language') !== 'true' &&
          (merged.defaultLanguage === 'fa' || merged.defaultLanguage === 'en')
        ) {
          setLanguage(merged.defaultLanguage);
        }
      }
    } catch {
      // keep defaults
    } finally {
      setGeneralSettingsReady(true);
    }
  }, [setLanguage]);

  useEffect(() => {
    void refreshGeneralSettings();
  }, [refreshGeneralSettings]);

  // Sync whether public gallery is enabled at root URL
  useEffect(() => {
    fetch('/api/gallery/public/bootstrap')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d?.settings?.publicGalleryEnabled === 'boolean') {
          setPublicGalleryEnabled(d.settings.publicGalleryEnabled);
        }
      })
      .catch(() => {});
  }, []);

  // Keep browser Back/Forward synced with public/login/panel/error views and activeTab
  useEffect(() => {
    const onPop = () => {
      const parsed = parseAppRoute(window.location.pathname);
      setPublicRoute(parsed.route);
      if (parsed.route === 'error') {
        setErrorRouteCode(parsed.errorCode);
      } else if (parsed.route === 'panel') {
        setActiveTab(readInitialPanelTab());
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Keep /panel?tab=<activeTab> synchronized in the URL so F5 refreshes stay on the same panel page
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (publicRoute !== 'panel') return;
    const p = window.location.pathname.toLowerCase();
    if (!p.startsWith('/panel') && !p.startsWith('/admin')) return;
    try {
      const url = new URL(window.location.href);
      if (activeTab && activeTab !== 'video-gallery') {
        url.searchParams.set('tab', activeTab);
      } else {
        url.searchParams.delete('tab');
      }
      const next = `${url.pathname}${url.search}${url.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (next !== current) {
        window.history.replaceState({}, '', next);
      }
    } catch {}
  }, [publicRoute, activeTab]);

  const navigateRoute = useCallback((next: 'gallery' | 'login' | 'panel') => {
    setPublicRoute(next);
    try {
      const target =
        next === 'login'
          ? '/login'
          : next === 'panel'
          ? activeTab && activeTab !== 'video-gallery'
            ? `/panel?tab=${encodeURIComponent(activeTab)}`
            : '/panel'
          : '/';
      const current = `${window.location.pathname}${window.location.search}`;
      if (current !== target) {
        window.history.pushState({}, '', target);
      }
    } catch {}
  }, [activeTab]);

  // Sync admin/settings state when authenticated (only fetch stores allowed by RBAC to avoid 403 requests)
  const refreshAdminStores = useCallback(async () => {
    const isSuper = isUserSuperAdmin(user, effectivePolicy);
    const canUsers = isSuper || isTabAllowed('settings-users', effectivePolicy, user) || isTabAllowed('settings-rbac', effectivePolicy, user);
    const canAd = isSuper || isTabAllowed('settings-ad', effectivePolicy, user) || isTabAllowed('settings-rbac', effectivePolicy, user);
    const tasks: Promise<unknown>[] = [refreshGeneralSettings()];
    if (canAd) {
      tasks.push(
        syncActiveDirectoryConfigFromDatabase().then((cfg) => {
          if (cfg) setAdConfig(cfg);
        })
      );
    }
    if (canUsers) {
      tasks.push(
        syncAccessPoliciesFromDatabase(),
        syncLocalGroupsFromDatabase(),
        syncLocalUsersFromDatabase()
      );
    }
    await Promise.allSettled(tasks);
  }, [user, effectivePolicy, refreshGeneralSettings]);

  useEffect(() => {
    if (!isAuthenticated) {
      setOpenVideoReportsCount(0);
      setOpenPodcastReportsCount(0);
      return;
    }
    void refreshAdminStores();
    const canPollVideoReports = isTabAllowed('video-reports', effectivePolicy, user);
    const canPollPodcastReports = isTabAllowed('podcast-reports', effectivePolicy, user);
    const refreshReportBadge = () => {
      if (canPollVideoReports) {
        fetchVideoReportsStats()
          .then((res) => setOpenVideoReportsCount(res.canAccess ? (res.openCount ?? 0) : 0))
          .catch(() => {});
      } else {
        setOpenVideoReportsCount(0);
      }
      if (canPollPodcastReports) {
        fetchPodcastReportsStats()
          .then((res) => setOpenPodcastReportsCount(res.canAccess ? (res.openCount ?? 0) : 0))
          .catch(() => {});
      } else {
        setOpenPodcastReportsCount(0);
      }
    };
    refreshReportBadge();
    const interval =
      canPollVideoReports || canPollPodcastReports
        ? window.setInterval(refreshReportBadge, 30_000)
        : undefined;
    window.addEventListener('vg-video-reports-changed', refreshReportBadge);
    window.addEventListener('vg-podcast-reports-changed', refreshReportBadge);
    return () => {
      if (interval !== undefined) window.clearInterval(interval);
      window.removeEventListener('vg-video-reports-changed', refreshReportBadge);
      window.removeEventListener('vg-podcast-reports-changed', refreshReportBadge);
    };
  }, [isAuthenticated, refreshAdminStores, effectivePolicy, user]);

  // Redirect away from disallowed tab based on RBAC
  useEffect(() => {
    if (!isAuthenticated) return;
    if (!VALID_TABS.includes(activeTab)) {
      setActiveTab('video-gallery');
      return;
    }
    if (!isSuperAdmin && (activeTab.startsWith('settings') || activeTab === 'general-settings')) {
      setActiveTab('profile-security');
      return;
    }
    if (!isTabAllowed(activeTab, effectivePolicy, user)) {
      setActiveTab('profile-security');
    }
  }, [isAuthenticated, activeTab, isSuperAdmin, effectivePolicy, user]);

  const handleChangeTheme = (nextTheme: ThemeType) => {
    setPanelTheme(nextTheme);
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    localStorage.setItem('user_customized_theme', 'true');
  };

  const handleResetThemeToDefault = () => {
    localStorage.removeItem('user_customized_theme');
    const def = (generalSettings.defaultTheme as ThemeType) || 'light';
    setPanelTheme(def);
    localStorage.setItem(THEME_STORAGE_KEY, def);
  };

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      return next;
    });
  };

  const handleSidebarResizeCommit = (widthPx: number, shouldExpand?: boolean) => {
    const clamped = Math.min(600, Math.max(160, Math.round(widthPx)));
    setSidebarWidthPx(clamped);
    localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
    if (shouldExpand) {
      setIsSidebarCollapsed(false);
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false');
    }
  };

  const handleSaveAdConfig = (newConfig: ActiveDirectoryConfig, skipBackendPost = false) => {
    setAdConfig(newConfig);
    saveActiveDirectoryConfig(newConfig, { skipBackendPost });
  };

  if (authLoading) {
    return (
      <NetworkSocketLoader
        fullScreen
        isEn={isEn}
        isLightMode={isLightMode}
      />
    );
  }

  if (watchVideoId) {
    return (
      <FullscreenSharePlayer
        videoId={watchVideoId}
        isAuthenticated={isAuthenticated}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        onClose={() => {
          setWatchVideoId(null);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('watch');
            window.history.replaceState({}, '', url.toString());
          } catch {}
        }}
      />
    );
  }

  if (watchLiveId) {
    return (
      <LiveStreamViewerModal
        streamId={watchLiveId}
        isAuthenticated={isAuthenticated}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        fullPage={true}
        onClose={() => {
          setWatchLiveId(null);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('live');
            window.history.replaceState({}, '', url.toString());
          } catch {}
        }}
      />
    );
  }

  if (publicRoute === 'error') {
    return (
      <HttpErrorPage
        statusCode={errorRouteCode}
        isLightMode={isLightMode}
        onGoHome={() => navigateRoute('gallery')}
        onGoBack={() => {
          if (typeof window !== 'undefined' && window.history.length > 1) {
            window.history.back();
          } else {
            navigateRoute('gallery');
          }
        }}
        onRetry={() => {
          if (errorRouteCode === 401) {
            navigateRoute('login');
          } else {
            navigateRoute('gallery');
          }
        }}
      />
    );
  }

  if (!isAuthenticated) {
    if (publicGalleryEnabled && publicRoute !== 'login') {
      return (
        <>
          <PublicGalleryView
            panelTitle={generalSettings.panelTitle}
            isAuthenticated={false}
            isLightMode={isLightMode}
            onToggleTheme={() => handleChangeTheme(isLightMode ? 'obsidian' : 'light')}
            onOpenLogin={() => navigateRoute('login')}
          />
          <PodcastPlayerDock isEn={isEn} isRtl={isRtl} isLightMode={isLightMode} bottomOffsetClass="bottom-4" />
          <LiveAudioFloatingHost
            isAuthenticated={false}
            isRtl={isRtl}
            isEn={isEn}
            isLightMode={isLightMode}
            bottomOffsetClass="bottom-4"
          />
        </>
      );
    }
    return (
      <LoginPage
        currentTheme={panelTheme as any}
        onThemeChange={(theme) => handleChangeTheme(theme as ThemeType)}
        initialSettings={generalSettings}
        settingsReady={generalSettingsReady}
        onLoginSuccess={() => navigateRoute('panel')}
        onBackToGallery={publicGalleryEnabled ? () => navigateRoute('gallery') : undefined}
      />
    );
  }

  // Authenticated user viewing the public gallery portal
  if (publicRoute === 'gallery') {
    return (
      <>
        <PublicGalleryView
          panelTitle={generalSettings.panelTitle}
          isAuthenticated={true}
          isLightMode={isLightMode}
          onToggleTheme={() => handleChangeTheme(isLightMode ? 'obsidian' : 'light')}
          onOpenLogin={() => navigateRoute('panel')}
          onOpenAdminPanel={() => navigateRoute('panel')}
        />
        <PodcastPlayerDock isEn={isEn} isRtl={isRtl} isLightMode={isLightMode} bottomOffsetClass="bottom-4" />
        <LiveAudioFloatingHost
          isAuthenticated={true}
          isRtl={isRtl}
          isEn={isEn}
          isLightMode={isLightMode}
          bottomOffsetClass="bottom-4"
        />
      </>
    );
  }

  const isSettingsGroupTab =
    activeTab === 'settings-users' ||
    activeTab === 'settings-rbac' ||
    activeTab === 'settings-backup';

  const settingsSubTab =
    activeTab === 'settings-rbac'
      ? 'rbac'
      : activeTab === 'settings-backup'
      ? 'backup'
      : 'users';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`h-dvh w-screen overflow-hidden flex flex-col font-sans ${
        isLightMode ? 'bg-slate-100 text-slate-900' : 'bg-[#060911] text-slate-100'
      }`}
    >
      {/* Header Navbar (Quick LLDP Scan removed) */}
      <Navbar
        panelTheme={panelTheme}
        onChangeTheme={handleChangeTheme}
        onResetThemeToDefault={handleResetThemeToDefault}
        onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
        onOpenSettings={isSuperAdmin ? () => setActiveTab('general-settings') : undefined}
        onOpenUpdateSettings={isSuperAdmin ? () => setActiveTab('settings-update') : undefined}
        customTitle={generalSettings.panelTitle || 'VideoGallery'}
        customSubtitle={generalSettings.panelSubtitle || ''}
        logoType={(generalSettings.logoType as any) || 'default'}
        logoPreset={generalSettings.logoPreset || 'shield'}
        logoCustomUrl={generalSettings.logoCustomUrl}
        isMobileMenuOpen={isMobileMenuOpen}
        onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
        openVideoReportsCount={openVideoReportsCount}
        onOpenVideoReports={() => setActiveTab('video-reports')}
        onOpenProfileSecurity={() => setActiveTab('profile-security')}
        onOpenPublicGallery={() => navigateRoute('gallery')}
      />

      {/* Main Content Shell */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={(tab) => setActiveTab(tab)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
          sidebarWidthPx={sidebarWidthPx}
          onSidebarResizeCommit={handleSidebarResizeCommit}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          onOpenReleaseNotes={() => setIsReleaseNotesOpen(true)}
          effectivePolicy={effectivePolicy}
          user={user}
          isLightMode={isLightMode}
          openVideoReportsCount={openVideoReportsCount}
          openPodcastReportsCount={openPodcastReportsCount}
        />

        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar [scrollbar-gutter:stable]">
          <ErrorBoundary>
            {/* Monitor & Analysis */}
            <div className={activeTab === 'video-gallery' ? 'contents' : 'hidden'}>
              <GalleryManagementView
                isLightMode={isLightMode}
                onOpenPublicGallery={() => navigateRoute('gallery')}
                onNavigateToRbac={isSuperAdmin ? () => setActiveTab('settings-rbac') : undefined}
                onNavigateToVideoSettings={
                  isTabAllowed('video-settings', effectivePolicy, user)
                    ? () => setActiveTab('video-settings')
                    : undefined
                }
              />
            </div>

            {visitedTabs.includes('podcast-gallery') && (
              <div className={activeTab === 'podcast-gallery' ? 'contents' : 'hidden'}>
                <PodcastManagementView
                  isLightMode={isLightMode}
                  isEn={isEn}
                  isRtl={isRtl}
                  onOpenPublicGallery={() => navigateRoute('gallery')}
                  onNavigateToSettings={
                    isTabAllowed('podcast-settings', effectivePolicy, user)
                      ? () => setActiveTab('podcast-settings')
                      : undefined
                  }
                />
              </div>
            )}

            {isTabAllowed('video-settings', effectivePolicy, user) && visitedTabs.includes('video-settings') && (
              <div className={activeTab === 'video-settings' ? 'contents' : 'hidden'}>
                <VideoSettingsView
                  isLightMode={isLightMode}
                  onOpenGallery={() => setActiveTab('video-gallery')}
                  onOpenPublicGallery={() => navigateRoute('gallery')}
                />
              </div>
            )}

            {isTabAllowed('podcast-settings', effectivePolicy, user) && visitedTabs.includes('podcast-settings') && (
              <div className={activeTab === 'podcast-settings' ? 'contents' : 'hidden'}>
                <PodcastSettingsView
                  isLightMode={isLightMode}
                  onOpenPodcasts={() => setActiveTab('podcast-gallery')}
                  onOpenPublicGallery={() => navigateRoute('gallery')}
                />
              </div>
            )}

            {visitedTabs.includes('video-analytics') && (
              <div className={activeTab === 'video-analytics' ? 'contents' : 'hidden'}>
                <VideoAnalyticsView
                  isEn={isEn}
                  isRtl={isRtl}
                  isLightMode={isLightMode}
                  isActive={activeTab === 'video-analytics'}
                />
              </div>
            )}

            {isTabAllowed('podcast-analytics', effectivePolicy, user) && visitedTabs.includes('podcast-analytics') && (
              <div className={activeTab === 'podcast-analytics' ? 'contents' : 'hidden'}>
                <PodcastAnalyticsView
                  isEn={isEn}
                  isRtl={isRtl}
                  isLightMode={isLightMode}
                  isActive={activeTab === 'podcast-analytics'}
                />
              </div>
            )}

            {isTabAllowed('video-reports', effectivePolicy, user) && visitedTabs.includes('video-reports') && (
              <div className={activeTab === 'video-reports' ? 'contents' : 'hidden'}>
                <VideoReportsView
                  isEn={isEn}
                  isRtl={isRtl}
                  isLightMode={isLightMode}
                  isActive={activeTab === 'video-reports'}
                  onStatsChange={setOpenVideoReportsCount}
                />
              </div>
            )}

            {isTabAllowed('podcast-reports', effectivePolicy, user) && visitedTabs.includes('podcast-reports') && (
              <div className={activeTab === 'podcast-reports' ? 'contents' : 'hidden'}>
                <PodcastReportsView
                  isEn={isEn}
                  isRtl={isRtl}
                  isLightMode={isLightMode}
                  isActive={activeTab === 'podcast-reports'}
                  onStatsChange={setOpenPodcastReportsCount}
                />
              </div>
            )}

            {visitedTabs.includes('logs') && (
              <div className={activeTab === 'logs' ? 'contents' : 'hidden'}>
                <AuditLogsView
                  isLightMode={isLightMode}
                  onNavigateToRetentionSettings={
                    isSuperAdmin ? () => setActiveTab('settings-log-retention') : undefined
                  }
                  initialSection={auditInitialSection}
                  onConsumeInitialFilter={() => setAuditInitialSection(null)}
                  effectivePolicy={effectivePolicy}
                  currentUser={user}
                />
              </div>
            )}

            {visitedTabs.includes('profile-security') && (
              <div className={activeTab === 'profile-security' ? 'contents' : 'hidden'}>
                <UserProfileSecurityView
                  isLightMode={isLightMode}
                  isActive={activeTab === 'profile-security'}
                  initialSubTab={profileInitialSubTab}
                  onConsumeInitialSubTab={() => setProfileInitialSubTab(null)}
                />
              </div>
            )}

            {/* Admin & Settings (Super Admin Only) */}
            {isSuperAdmin && (
              <>
                {(visitedTabs.includes('general-settings') || visitedTabs.includes('settings')) && (
                  <div
                    className={
                      activeTab === 'general-settings' || activeTab === 'settings'
                        ? 'contents'
                        : 'hidden'
                    }
                  >
                    <GeneralSettingsView
                      isLightMode={isLightMode}
                      isActive={activeTab === 'general-settings' || activeTab === 'settings'}
                      panelTheme={panelTheme}
                      onChangeTheme={handleChangeTheme}
                      onNavigateToTab={(tab) => {
                        if (VALID_TABS.includes(tab as ActiveTab)) {
                          setActiveTab(tab as ActiveTab);
                        }
                      }}
                      onSettingsSaved={(updated) => {
                        setGeneralSettings(updated);
                        if (updated.panelTitle) document.title = updated.panelTitle;
                        updateDocumentFavicon(updated as any);
                      }}
                    />
                  </div>
                )}

                {visitedTabs.includes('settings-ad') && (
                  <div className={activeTab === 'settings-ad' ? 'contents' : 'hidden'}>
                    <div className="max-w-7xl mx-auto px-2 sm:px-4 py-3">
                      <ActiveDirectoryTab
                        config={adConfig}
                        onSaveConfig={handleSaveAdConfig}
                        onNavigateToConnectionSettings={() => setActiveTab('settings-ldap')}
                        isLightMode={isLightMode}
                      />
                    </div>
                  </div>
                )}

                {visitedTabs.some((tab) =>
                  ['settings-users', 'settings-rbac', 'settings-backup'].includes(tab)
                ) && (
                  <div className={isSettingsGroupTab ? 'contents' : 'hidden'}>
                    <SettingsView
                      activeSubTab={settingsSubTab}
                      onSelectSubTab={(sub) => {
                        setActiveTab(
                          sub === 'rbac'
                            ? 'settings-rbac'
                            : sub === 'backup'
                            ? 'settings-backup'
                            : 'settings-users'
                        );
                      }}
                      onRefreshAllData={refreshAdminStores}
                      isLightMode={isLightMode}
                    />
                  </div>
                )}

                {visitedTabs.includes('settings-log-retention') && (
                  <div className={activeTab === 'settings-log-retention' ? 'contents' : 'hidden'}>
                    <LogRetentionSettingsView
                      isLightMode={isLightMode}
                      onNavigateToLogs={() => {
                        setAuditInitialSection('logins');
                        setActiveTab('logs');
                      }}
                    />
                  </div>
                )}

                {visitedTabs.includes('settings-services') && (
                  <div className={activeTab === 'settings-services' ? 'contents' : 'hidden'}>
                    <PanelServicesView
                      isLightMode={isLightMode}
                      isActive={activeTab === 'settings-services'}
                    />
                  </div>
                )}

                {visitedTabs.includes('settings-ldap') && (
                  <div className={activeTab === 'settings-ldap' ? 'contents' : 'hidden'}>
                    <LdapConnectionSettingsView
                      config={adConfig}
                      onSaveConfig={handleSaveAdConfig}
                      onNavigateToDirectory={() => setActiveTab('settings-ad')}
                      isLightMode={isLightMode}
                    />
                  </div>
                )}

                {visitedTabs.includes('settings-update') && (
                  <div className={activeTab === 'settings-update' ? 'contents' : 'hidden'}>
                    <PanelUpdateSettingsView isLightMode={isLightMode} />
                  </div>
                )}

                {visitedTabs.includes('settings-email') && (
                  <div className={activeTab === 'settings-email' ? 'contents' : 'hidden'}>
                    <EmailSettingsView isLightMode={isLightMode} />
                  </div>
                )}

                {visitedTabs.includes('settings-ssl') && (
                  <div className={activeTab === 'settings-ssl' ? 'contents' : 'hidden'}>
                    <SslPortSettingsView isLightMode={isLightMode} />
                  </div>
                )}
              </>
            )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Minimal Footer: App Version */}
      <footer className="h-8 spatial-glass text-slate-300 flex items-center px-2.5 sm:px-4 lg:px-6 gap-2 shrink-0 justify-end text-[11px] border-t border-white/10 select-none relative z-[10000] backdrop-blur-xl">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">

          <button
            type="button"
            onClick={() => setIsReleaseNotesOpen(true)}
            className="font-mono text-slate-400 hover:text-cyan-300 text-[10px] flex items-center gap-1.5 transition cursor-pointer"
            title={t('footer_view_release')}
          >
            <span>{generalSettings.panelTitle || 'VideoGallery'}</span>
            <span className="text-cyan-400 font-bold bg-white/5 hover:bg-white/10 px-1.5 py-0.2 rounded border border-white/10">
              v{APP_VERSION}
            </span>
          </button>
        </div>
      </footer>

      {/* Modals */}
      <ReleaseNotesModal
        isOpen={isReleaseNotesOpen}
        onClose={() => setIsReleaseNotesOpen(false)}
        isLightMode={isLightMode}
      />
      {/* Persistent Floating Podcast Player Dock */}
      <PodcastPlayerDock isEn={isEn} isRtl={isRtl} isLightMode={isLightMode} bottomOffsetClass="bottom-10" />
      {/* Persistent Floating Live Podcast Mini-Player */}
      <LiveAudioFloatingHost
        isAuthenticated={true}
        isRtl={isRtl}
        isEn={isEn}
        isLightMode={isLightMode}
        bottomOffsetClass="bottom-10"
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <UpdateProvider>
          <ModalDockProvider>
            <PodcastPlayerProvider>
              <LiveAudioBackgroundProvider>
                <CategoryNotificationWatcher />
                <MainShell />
              </LiveAudioBackgroundProvider>
            </PodcastPlayerProvider>
          </ModalDockProvider>
        </UpdateProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
