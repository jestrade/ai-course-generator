import type { ContentLanguage } from '@coursegen/shared';

const BADGES: Record<ContentLanguage, { code: string; label: string }> = {
  en: { code: 'EN', label: 'Content in English' },
  es: { code: 'ES', label: 'Content in Spanish' },
};

export function LanguageBadge({ language }: { language: ContentLanguage | null }) {
  if (!language) return null;
  const { code, label } = BADGES[language];
  return (
    <span className="ui-language" aria-label={label} title={label}>
      {code}
    </span>
  );
}
