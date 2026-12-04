/**
 * Minimal i18n for the merchant UI (and the checkout rate names): English is the source
 * language, French is the translation. No dependency, flat JSON catalogs.
 */
import en from "./en.json";
import fr from "./fr.json";

export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export type MessageKey = keyof typeof en;

const CATALOGS: Record<Locale, Partial<Record<MessageKey, string>>> = { en, fr };

/** "fr", "fr-FR", "fr_CA" → "fr". Anything unsupported or missing → English. */
export function resolveLocale(value: string | null | undefined): Locale {
  const language = (value ?? "").trim().toLowerCase().split(/[-_]/)[0];

  return (LOCALES as readonly string[]).includes(language) ? (language as Locale) : DEFAULT_LOCALE;
}

/** Shopify adds the merchant's `locale` to the query string of every embedded app request. */
export function localeFromRequest(request: Request): Locale {
  return resolveLocale(new URL(request.url).searchParams.get("locale"));
}

/**
 * Internal link that keeps the merchant's language. Shopify only adds `locale` to the first
 * app URL, so every link inside the app has to carry it forward.
 */
export function localizedHref(path: string, locale: Locale): string {
  const [pathname, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set("locale", locale);

  return `${pathname}?${params.toString()}`;
}

export function hasMessage(key: string): key is MessageKey {
  return key in en;
}

/** Translates `key`, replacing `{name}` with `params.name`. Falls back to English, then to the key. */
export function t(locale: Locale, key: MessageKey, params?: Record<string, string | number>): string {
  const template = CATALOGS[locale]?.[key] ?? CATALOGS[DEFAULT_LOCALE][key] ?? key;

  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params && name in params ? String(params[name]) : placeholder,
  );
}
