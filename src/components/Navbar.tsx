import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Palette,
  ChevronDown,
  Check,
  Globe,
  User,
  ShieldCheck,
  ArrowUpCircle,
  LogOut,
  Network,
  Router,
  Server,
  Cpu,
  Menu,
  X,
  Flag,
  ChevronLeft,
  ChevronRight,
  UserCog
} from 'lucide-react';
import { APP_VERSION } from '../appVersion';
import { useLanguage } from '../i18n';
import { useUpdate } from '../context/UpdateContext';
import { useAuth } from '../context/AuthContext';
import { canUserCheckUpdate, isUserSuperAdmin } from '../utils/rbac';

export type ThemeType = 'obsidian' | 'emerald' | 'cobalt' | 'rose' | 'amber' | 'light' | 'google-dark';

interface NavbarProps {
  panelTheme: ThemeType;
  onChangeTheme: (theme: ThemeType) => void;
  onResetThemeToDefault?: () => void;
  onOpenReleaseNotes?: () => void;
  onOpenSettings?: () => void;
  onOpenUpdateSettings?: () => void;
  customTitle?: string;
  customSubtitle?: string;
  logoType?: 'default' | 'preset' | 'custom_url';
  logoPreset?: string;
  logoCustomUrl?: string;
  isMobileMenuOpen?: boolean;
  onToggleMobileMenu?: () => void;
  openVideoReportsCount?: number;
  onOpenVideoReports?: () => void;
  onOpenProfileSecurity?: () => void;
  onOpenPublicGallery?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  panelTheme,
  onChangeTheme,
  onResetThemeToDefault,
  onOpenReleaseNotes,
  onOpenSettings,
  onOpenUpdateSettings,
  customTitle,
  customSubtitle,
  logoType = 'default',
  logoPreset = 'network',
  logoCustomUrl,
  isMobileMenuOpen = false,
  onToggleMobileMenu,
  openVideoReportsCount = 0,
  onOpenVideoReports,
  onOpenProfileSecurity,
  onOpenPublicGallery,
}) => {
  const { t, language, setLanguage, resetToDefaultLanguage, isCustomizedByUser, isRtl, isEn } = useLanguage();
  const { updateInfo, checking, checkUpdate, checkFeedback, dismissFeedback } = useUpdate();
  const { user, logout, effectivePolicy } = useAuth();
  const isSuperAdmin = isUserSuperAdmin(user, effectivePolicy);
  const hasUpdate = Boolean(updateInfo?.hasUpdate);
  const canCheck = canUserCheckUpdate(user, effectivePolicy);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const canViewVideoReports =
    isSuperAdmin || Boolean(effectivePolicy?.canViewVideoReports);

  const isThemeCustomized = typeof window !== 'undefined' && localStorage.getItem('user_customized_theme') === 'true';
  const isLightMode = panelTheme === 'light';

  const displayName = user?.fullName || user?.username || (isEn ? 'Admin' : 'مدیر');
  const displayRole = user?.role || (isEn ? 'Super Administrator' : 'مدیر ارشد سیستم');
  const displayEmail = user?.email || 'admin@basepanel.internal';

  useEffect(() => {
    if (!profileOpen) return;
    const handleOutsideClick = (event: Event) => {
      const target = event.target as Node | null;
      if (profileOpen && profileRef.current && target && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick, true);
    window.addEventListener('mousedown', handleOutsideClick, true);
    window.addEventListener('touchstart', handleOutsideClick, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsideClick, true);
      window.removeEventListener('mousedown', handleOutsideClick, true);
      window.removeEventListener('touchstart', handleOutsideClick, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  const themeOptions: { id: ThemeType; nameKey: string; color: string; bgClass: string; nameEn: string; nameFa: string }[] = [
    { id: 'obsidian', nameKey: 'theme_obsidian', color: '#6366f1', bgClass: 'bg-indigo-600', nameEn: 'Obsidian', nameFa: 'آبسیدین' },
    { id: 'emerald', nameKey: 'theme_emerald', color: '#10b981', bgClass: 'bg-emerald-500', nameEn: 'Emerald', nameFa: 'زمردی' },
    { id: 'cobalt', nameKey: 'theme_cobalt', color: '#0284c7', bgClass: 'bg-sky-600', nameEn: 'Cobalt', nameFa: 'کبالت' },
    { id: 'rose', nameKey: 'theme_rose', color: '#f43f5e', bgClass: 'bg-rose-500', nameEn: 'Rose', nameFa: 'رز سرخ' },
    { id: 'amber', nameKey: 'theme_amber', color: '#f59e0b', bgClass: 'bg-amber-500', nameEn: 'Amber', nameFa: 'کهربایی' },
    { id: 'light', nameKey: 'theme_light', color: '#64748b', bgClass: 'bg-slate-400', nameEn: 'Light', nameFa: 'روشن' },
    { id: 'google-dark', nameKey: 'theme_google_dark', color: '#8ab4f8', bgClass: 'bg-blue-400', nameEn: 'Google Dark', nameFa: 'گوگل دارک' },
  ];

  const currentThemeObj = themeOptions.find((t) => t.id === panelTheme) || themeOptions[0];

  const getTitleInitials = (title?: string): string => {
    if (!title || !title.trim()) return 'BP';
    const clean = title.trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0].slice(0, 1) + words[1].slice(0, 1)).toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  };

  const activeTitle = customTitle || t('app_title');
  const dynamicInitials = getTitleInitials(activeTitle);

  const getUserInitials = (name: string): string => {
    const clean = name.trim();
    if (!clean) return '';
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const first = Array.from(words[0])[0] || '';
      const second = Array.from(words[1])[0] || '';
      return `${first}${second}`.toUpperCase();
    }
    const chars = Array.from(clean);
    return chars.slice(0, 2).join('').toUpperCase();
  };

  const userInitials = getUserInitials(displayName);
  const RowChevron = isRtl ? ChevronLeft : ChevronRight;

  return (
    <header className={`h-14 spatial-glass flex items-center justify-between px-2.5 sm:px-4 lg:px-6 gap-2 shrink-0 border-b sticky top-0 z-50 backdrop-blur-xl ${
      isLightMode
        ? 'text-slate-900 border-slate-200 shadow-sm'
        : 'text-white border-white/10 shadow-xl'
    }`}>
      {/* Brand & Identity + Mobile/Tablet Menu Toggle */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onToggleMobileMenu && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className={`lg:hidden p-1.5 sm:p-2 rounded-xl border transition active:scale-95 cursor-pointer shrink-0 ${
              isLightMode
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700 hover:text-slate-900'
                : 'bg-white/5 hover:bg-white/15 border-white/15 text-slate-200 hover:text-white'
            }`}
            title={isMobileMenuOpen ? (isEn ? 'Close navigation menu' : 'بستن منوی دسترسی') : (isEn ? 'Open navigation menu' : 'باز کردن منوی دسترسی')}
            aria-label={isMobileMenuOpen ? (isEn ? 'Close navigation menu' : 'بستن منوی دسترسی') : (isEn ? 'Open navigation menu' : 'باز کردن منوی دسترسی')}
            aria-expanded={Boolean(isMobileMenuOpen)}
            id="navbar-mobile-menu-btn"
          >
            {isMobileMenuOpen ? (
              <X className={`w-4 h-4 ${isLightMode ? 'text-indigo-600' : 'text-cyan-400'}`} />
            ) : (
              <Menu className={`w-4 h-4 ${isLightMode ? 'text-indigo-600' : 'text-cyan-400'}`} />
            )}
          </button>
        )}

        {logoType === 'custom_url' && logoCustomUrl ? (
          <img
            src={logoCustomUrl}
            alt="Logo"
            className="w-8 h-8 min-w-8 min-h-8 max-w-8 max-h-8 rounded-xl object-contain shadow-[0_0_15px_rgba(99,102,241,0.5)] border border-white/20 p-0.5 bg-black/40 shrink-0"
          />
        ) : logoType === 'preset' ? (
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-cyan-400 flex items-center justify-center font-bold text-white shadow-[0_0_15px_rgba(99,102,241,0.5)] text-xs border border-white/20 shrink-0">
            {logoPreset === 'shield' ? (
              <ShieldCheck className="w-4 h-4 text-white" />
            ) : logoPreset === 'server' ? (
              <Server className="w-4 h-4 text-white" />
            ) : logoPreset === 'router' ? (
              <Router className="w-4 h-4 text-white" />
            ) : logoPreset === 'cpu' ? (
              <Cpu className="w-4 h-4 text-white" />
            ) : logoPreset === 'globe' ? (
              <Globe className="w-4 h-4 text-white" />
            ) : (
              <Network className="w-4 h-4 text-white" />
            )}
          </div>
        ) : (
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-cyan-400 flex items-center justify-center font-bold text-white shadow-[0_0_15px_rgba(99,102,241,0.5)] text-xs font-mono pulse-glow-cyan border border-white/20 shrink-0">
            {dynamicInitials}
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <h1 className="text-xs sm:text-base font-bold tracking-tight text-white font-mono glow-text-cyan flex items-center gap-1.5 min-w-0">
              <span className="truncate">{activeTitle}</span>
              {!customTitle && (
                <span className="hidden sm:inline-block text-indigo-400 text-[11px] font-semibold px-1.5 py-0.2 rounded bg-indigo-500/20 border border-indigo-500/30 shrink-0">
                  {t('app_edition')}
                </span>
              )}
            </h1>
          </div>
          <p className="text-[10px] text-slate-400 hidden md:block font-sans truncate max-w-[320px]">
            {customSubtitle || t('app_subtitle')}
          </p>
        </div>
      </div>

      {/* Clean Uncluttered Header Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Public Video Gallery Shortcut */}
        {onOpenPublicGallery && (
          <button
            type="button"
            onClick={onOpenPublicGallery}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border font-medium text-xs shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0 ${
              isLightMode
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800 hover:text-blue-700'
                : 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200 hover:text-cyan-300'
            }`}
            title={isEn ? 'Open Public Video Gallery' : 'مشاهده گالری عمومی ویدیوها'}
          >
            <Globe className={`w-3.5 h-3.5 ${isLightMode ? 'text-blue-600' : 'text-cyan-400'}`} />
            <span className="hidden md:inline">{isEn ? 'Public Gallery' : 'گالری عمومی'}</span>
          </button>
        )}

        {/* Video Reports Shortcut */}
        {canViewVideoReports && onOpenVideoReports && (
          <button
            type="button"
            onClick={onOpenVideoReports}
            className={`relative flex items-center justify-center p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border font-medium text-xs shadow-xs transition active:scale-95 cursor-pointer ${
              isLightMode
                ? 'bg-slate-100 hover:bg-rose-50 border-slate-300 text-slate-800 hover:text-rose-700'
                : 'bg-white/5 hover:bg-rose-500/15 border-white/15 text-slate-200 hover:text-rose-300'
            }`}
            title={isEn ? 'Video Reports' : 'گزارش‌های ویدیوها'}
            id="navbar-video-reports-btn"
          >
            <Flag className={`w-4 h-4 ${isLightMode ? 'text-rose-600' : 'text-rose-400'}`} />
            {openVideoReportsCount > 0 && (
              <span
                className={`ms-1 inline-flex items-center justify-center rounded-full bg-rose-600 text-white font-bold font-mono tabular-nums leading-none shrink-0 shadow-xs ${
                  openVideoReportsCount > 99
                    ? 'min-w-[18px] h-[16px] px-1 text-[8px]'
                    : openVideoReportsCount >= 10
                    ? 'w-[17px] h-[17px] text-[8.5px]'
                    : 'w-4 h-4 text-[9px]'
                }`}
              >
                {openVideoReportsCount > 99 ? '99+' : openVideoReportsCount}
              </span>
            )}
          </button>
        )}


        {/* Separator */}
        <div className={`hidden sm:block h-5 w-px ${isLightMode ? 'bg-slate-300' : 'bg-white/10'}`}></div>

        {/* Profile Trigger & Redesigned Dropdown Menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((prev) => !prev)}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
            aria-label={t('profile_menu_title')}
            title={t('profile_menu_title')}
            id="profile-dropdown-btn"
            className={`group flex items-center gap-2 p-1 ${isRtl ? 'sm:ps-1 sm:pe-2' : 'sm:ps-1 sm:pe-2'} sm:py-1 rounded-full border transition-colors duration-150 cursor-pointer ${
              profileOpen
                ? isLightMode
                  ? 'bg-slate-200/80 border-slate-300 text-slate-900'
                  : 'bg-white/12 border-white/25 text-white'
                : isLightMode
                ? 'bg-slate-100/90 hover:bg-slate-200/70 border-slate-200 hover:border-slate-300 text-slate-800'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/12 hover:border-white/20 text-slate-200'
            }`}
          >
            {/* User Initials Avatar (dot appears strictly when an update is available) */}
            <div className="relative flex items-center justify-center w-7 h-7 rounded-full shrink-0 text-[11px] font-semibold tracking-tight select-none bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-xs">
              {userInitials ? (
                <span className={isRtl ? 'font-sans' : 'font-mono'}>{userInitials}</span>
              ) : (
                <User className="w-3.5 h-3.5" />
              )}
              {hasUpdate && (
                <span
                  className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5 z-10"
                  title={t('update_available_title')}
                >
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 border-2 ${
                      isLightMode ? 'border-white' : 'border-slate-950'
                    }`}
                  />
                </span>
              )}
            </div>

            {/* Clean Name & Secondary Line */}
            <div className={`hidden sm:flex flex-col ${isRtl ? 'text-right' : 'text-left'} leading-tight min-w-0 max-w-[128px]`}>
              <span className={`text-xs font-semibold truncate ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                {displayName}
              </span>
              {hasUpdate ? (
                <span className={`text-[10px] font-mono tabular-nums truncate ${isLightMode ? 'text-rose-600' : 'text-rose-300'}`}>
                  {isEn ? `Update v${updateInfo?.latestVersion}` : `آپدیت v${updateInfo?.latestVersion}`}
                </span>
              ) : (
                <span className={`text-[10px] truncate ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}>
                  {displayRole}
                </span>
              )}
            </div>

            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                profileOpen ? 'rotate-180' : ''
              } ${isLightMode ? 'text-slate-500' : 'text-slate-400'}`}
            />
          </button>

          {/* Profile & Preferences Popover */}
          {profileOpen && (
            <>
              <div
                aria-hidden="true"
                className="fixed inset-0 z-40"
                onClick={() => setProfileOpen(false)}
              />

              <div
                role="menu"
                aria-labelledby="profile-dropdown-btn"
                className={`absolute ${isRtl ? 'left-0 text-right' : 'right-0 text-left'} mt-2 w-[min(19rem,calc(100vw-1rem))] max-h-[calc(100dvh-4.5rem)] overflow-y-auto custom-scrollbar rounded-2xl border shadow-2xl z-50 backdrop-blur-2xl transition-opacity duration-150 ${
                  isLightMode
                    ? 'bg-white border-slate-200/90 text-slate-900 shadow-slate-900/10'
                    : 'bg-[#0f1420]/96 border-white/[0.12] text-slate-100 shadow-black/50'
                }`}
              >
                {/* 1. Identity Header (Unboxed) */}
                <div className="px-4 py-3.5 flex items-center gap-3">
                  <div className="relative flex items-center justify-center w-10 h-10 rounded-full shrink-0 text-sm font-semibold select-none bg-gradient-to-br from-indigo-600 to-cyan-500 text-white shadow-sm ring-1 ring-black/5 dark:ring-white/15">
                    {userInitials ? (
                      <span className={isRtl ? 'font-sans' : 'font-mono'}>{userInitials}</span>
                    ) : (
                      <User className="w-4.5 h-4.5" />
                    )}
                    {hasUpdate && (
                      <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                        <span
                          className={`relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500 border-2 ${
                            isLightMode ? 'border-white' : 'border-[#0f1420]'
                          }`}
                        />
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold leading-snug truncate ${isLightMode ? 'text-slate-900' : 'text-white'}`}>
                      {displayName}
                    </p>
                    <p className={`text-[11px] leading-snug truncate mt-0.5 ${isLightMode ? 'text-slate-600' : 'text-slate-300'}`}>
                      {displayRole}
                    </p>
                    <p
                      dir="ltr"
                      className={`text-[11px] font-mono leading-snug truncate mt-0.5 ${isRtl ? 'text-right' : 'text-left'} ${
                        isLightMode ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    >
                      {displayEmail}
                    </p>
                  </div>
                </div>

                {/* 2. Primary Account & System Actions */}
                {(onOpenProfileSecurity || isSuperAdmin) && (
                  <div className={`border-t p-1.5 space-y-0.5 ${isLightMode ? 'border-slate-200/80' : 'border-white/[0.08]'}`}>
                    {onOpenProfileSecurity && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          onOpenProfileSecurity();
                        }}
                        className={`group w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                          isLightMode
                            ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                            : 'text-slate-200 hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <UserCog
                            className={`w-4 h-4 shrink-0 transition-colors ${
                              isLightMode
                                ? 'text-slate-500 group-hover:text-slate-800'
                                : 'text-slate-400 group-hover:text-cyan-300'
                            }`}
                          />
                          <span className="truncate">{isEn ? 'Account & Security (2FA)' : 'حساب کاربری و امنیت 2FA'}</span>
                        </span>
                        <RowChevron className={`w-3.5 h-3.5 shrink-0 opacity-50 group-hover:opacity-90 transition-opacity`} />
                      </button>
                    )}

                    {isSuperAdmin && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          if (onOpenUpdateSettings) {
                            onOpenUpdateSettings();
                          } else if (onOpenReleaseNotes) {
                            onOpenReleaseNotes();
                          }
                        }}
                        title={isEn ? 'Open Panel Updates and Release Notes in Settings' : 'باز کردن صفحه ارتقا و به‌روزرسانی پنل در تنظیمات'}
                        className={`group w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                          isLightMode
                            ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                            : 'text-slate-200 hover:bg-white/[0.07] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ArrowUpCircle
                            className={`w-4 h-4 shrink-0 transition-colors ${
                              hasUpdate
                                ? isLightMode
                                  ? 'text-rose-600'
                                  : 'text-rose-400'
                                : isLightMode
                                ? 'text-slate-500 group-hover:text-slate-800'
                                : 'text-slate-400 group-hover:text-indigo-300'
                            }`}
                          />
                          <span className="truncate">{isEn ? 'Updates & Releases' : 'به‌روزرسانی و نسخه‌ها'}</span>
                        </span>

                        <span className="flex items-center gap-1.5 shrink-0">
                          {hasUpdate && (
                            <span className="relative flex h-2 w-2">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                            </span>
                          )}
                          <span
                            dir="ltr"
                            className={`text-[11px] font-mono tabular-nums ${
                              hasUpdate
                                ? isLightMode
                                  ? 'text-rose-600 font-semibold'
                                  : 'text-rose-300 font-semibold'
                                : isLightMode
                                ? 'text-slate-500'
                                : 'text-slate-400'
                            }`}
                          >
                            v{hasUpdate ? updateInfo?.latestVersion : APP_VERSION}
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* 3. Preferences: Language Segmented Control & Theme Swatches */}
                <div className={`border-t px-3.5 py-3 space-y-3.5 ${isLightMode ? 'border-slate-200/80' : 'border-white/[0.08]'}`}>
                  {/* Language */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <span className={`flex items-center gap-1.5 text-[11px] font-medium ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                        <Globe className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span>{t('profile_language_title')}</span>
                      </span>
                      {isCustomizedByUser ? (
                        <button
                          type="button"
                          onClick={() => resetToDefaultLanguage()}
                          className={`text-[11px] font-medium cursor-pointer transition-colors ${
                            isLightMode ? 'text-indigo-600 hover:text-indigo-800' : 'text-cyan-400 hover:text-cyan-300'
                          }`}
                          title={isEn ? 'Reset to system default language' : 'بازنشانی به زبان پیش‌فرض سامانه'}
                        >
                          {t('profile_reset_to_default')}
                        </button>
                      ) : (
                        <span className={`text-[10px] ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          {t('profile_default_badge')}
                        </span>
                      )}
                    </div>

                    <div
                      className={`grid grid-cols-2 p-1 rounded-xl gap-1 ${
                        isLightMode ? 'bg-slate-100' : 'bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setLanguage('en')}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer ${
                          language === 'en'
                            ? isLightMode
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'bg-white/[0.14] text-white shadow-xs'
                            : isLightMode
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        English
                      </button>
                      <button
                        type="button"
                        onClick={() => setLanguage('fa')}
                        className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer ${
                          language === 'fa'
                            ? isLightMode
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'bg-white/[0.14] text-white shadow-xs'
                            : isLightMode
                            ? 'text-slate-600 hover:text-slate-900'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        فارسی
                      </button>
                    </div>
                  </div>

                  {/* Theme Swatches */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <span className={`flex items-center gap-1.5 text-[11px] font-medium min-w-0 ${isLightMode ? 'text-slate-600' : 'text-slate-400'}`}>
                        <Palette className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span>{t('profile_theme_title')}</span>
                        <span aria-hidden="true" className="opacity-50">·</span>
                        <span className={`truncate ${isLightMode ? 'text-slate-900' : 'text-slate-200'}`}>
                          {isEn ? currentThemeObj.nameEn : currentThemeObj.nameFa}
                        </span>
                      </span>
                      {isThemeCustomized && onResetThemeToDefault ? (
                        <button
                          type="button"
                          onClick={() => onResetThemeToDefault()}
                          className={`text-[11px] font-medium shrink-0 cursor-pointer transition-colors ${
                            isLightMode ? 'text-indigo-600 hover:text-indigo-800' : 'text-cyan-400 hover:text-cyan-300'
                          }`}
                          title={isEn ? 'Reset to system default theme' : 'بازنشانی به تم پیش‌فرض سامانه'}
                        >
                          {t('profile_reset_to_default')}
                        </button>
                      ) : (
                        <span className={`text-[10px] shrink-0 ${isLightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                          {t('profile_default_badge')}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-7 gap-1" role="radiogroup" aria-label={t('profile_theme_title')}>
                      {themeOptions.map((opt) => {
                        const isSelected = panelTheme === opt.id;
                        const label = isEn ? opt.nameEn : opt.nameFa;
                        const isLightSwatch = opt.id === 'light';
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={label}
                            title={label}
                            onClick={() => onChangeTheme(opt.id)}
                            className={`flex items-center justify-center h-8 rounded-lg transition-colors duration-150 cursor-pointer ${
                              isLightMode ? 'hover:bg-slate-100' : 'hover:bg-white/[0.06]'
                            }`}
                          >
                            <span
                              className={`flex items-center justify-center w-5.5 h-5.5 rounded-full transition-transform duration-150 ${
                                isSelected
                                  ? isLightMode
                                    ? 'scale-105 ring-2 ring-offset-2 ring-slate-900 ring-offset-white'
                                    : 'scale-105 ring-2 ring-offset-2 ring-white/90 ring-offset-[#0f1420]'
                                  : isLightSwatch
                                  ? 'border border-slate-300'
                                  : 'border border-white/15'
                              }`}
                              style={{ backgroundColor: isLightSwatch ? '#f8fafc' : opt.color }}
                            >
                              {isSelected && (
                                <Check
                                  className="w-3 h-3 stroke-[2.75]"
                                  style={{ color: isLightSwatch ? '#0f172a' : '#ffffff' }}
                                />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 4. Sign Out Footer */}
                <div className={`border-t p-1.5 ${isLightMode ? 'border-slate-200/80' : 'border-white/[0.08]'}`}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                      isLightMode
                        ? 'text-slate-700 hover:bg-rose-50 hover:text-rose-700'
                        : 'text-slate-300 hover:bg-rose-500/12 hover:text-rose-300'
                    }`}
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>{isEn ? 'Log out' : 'خروج از حساب کاربری'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

