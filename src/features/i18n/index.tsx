// Local-only bilingual chrome. No network, no translation service.
import React, { createContext, useContext, useEffect, useMemo } from 'react';

export type Language = 'en' | 'ar';

const ar = {
  home: 'الرئيسية',
  inbox: 'الوارد',
  tasks: 'المهام',
  calendar: 'التقويم',
  favorites: 'المفضلة',
  databases: 'قواعد البيانات',
  trash: 'المهملات',
  settings: 'الإعدادات',
  devices: 'الأجهزة والمزامنة',
  spaces: 'المساحات',
  global: 'عام',
  workspace: 'مساحة العمل',
  quickCapture: 'التقاط سريع',
  searchPlaceholder: 'ابحث في الملاحظات والمهام والملفات...',
  personal: 'مساحتك الشخصية',
  unavailableTitle: 'هذه الوحدة غير متاحة بعد',
  unavailableBody: 'هذه الوحدة مصممة بالكامل لكنها غير مطبقة في هذا الإصدار. لم يتم إضافة أي بيانات تجريبية.',
  en: 'الإنجليزية',
  files: 'الملفات',
  documents: 'المستندات',
  research: 'البحث',
  whiteboard: 'السبورة',
  templates: 'القوالب',
  recovery: 'الاستعادة والسلامة',
  automation: 'الأتمتة',
  backup: 'النسخ الاحتياطي',
  journal: 'العادات والمذكرات',
  importExport: 'الاستيراد والتصدير',
  onboarding: 'الإعداد الأولي والقفل',
  graph: 'الرسم البياني',
  pages: 'الصفحات',
  page: 'صفحة',
  close: 'إغلاق',
} as const;

const enDict: Record<string, string> = {
  home: 'Home', inbox: 'Inbox', tasks: 'Tasks', calendar: 'Calendar', favorites: 'Favorites',
  databases: 'Databases', trash: 'Trash', settings: 'Settings', devices: 'Devices & Sync',
  spaces: 'Spaces', global: 'Global', workspace: 'Workspace', quickCapture: 'Quick capture',
  searchPlaceholder: 'Search notes, tasks, files…', personal: 'Personal workspace',
  unavailableTitle: 'This module is not available yet',
  unavailableBody: 'This screen is designed but not implemented in this build. No sample data has been added.',
  en: 'English',
  files: 'Files', documents: 'Documents', research: 'Research', whiteboard: 'Whiteboard',
  templates: 'Templates', recovery: 'Recovery & vault', automation: 'Automation',
  backup: 'Backup', journal: 'Habits & journal', importExport: 'Import & export', onboarding: 'Setup & lock', graph: 'Graph', pages: 'Pages', page: 'Page', close: 'Close',
};

type Dict = Record<keyof typeof ar, string>;

interface I18nValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggle: () => void;
  t: (key: keyof typeof ar | string) => string;
  dir: 'ltr' | 'rtl';
}

const STORAGE_KEY = 'al-dafter-language';
const I18nContext = createContext<I18nValue | null>(null);

function readLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

export function I18nProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [language, setLanguageState] = React.useState<Language>(readLanguage);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = language === 'ar' ? 'ar-EG' : 'en';
    root.dir = language === 'ar' ? 'rtl' : 'ltr';
    try { localStorage.setItem(STORAGE_KEY, language); } catch { /* session only */ }
  }, [language]);

  const setLanguage = React.useCallback((lang: Language) => setLanguageState(lang), []);
  const toggle = React.useCallback(() => setLanguageState((l) => (l === 'en' ? 'ar' : 'en')), []);
  const t = React.useCallback(
    (key: keyof typeof ar | string) =>
      language === 'ar'
        ? (ar as Record<string, string>)[key] ?? key
        : enDict[key] ?? key,
    [language],
  );
  const dir: 'ltr' | 'rtl' = language === 'ar' ? 'rtl' : 'ltr';
  const value = useMemo(() => ({ language, setLanguage, toggle, t, dir }), [language, setLanguage, toggle, t, dir]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
