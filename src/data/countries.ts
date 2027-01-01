// Supported countries for the stock tools and the store catalog.
// Adding a country: CONTRIBUTING.md, "Adding a country". The tool descriptions are built from this file.

export const COUNTRY_CODES = [
  "US", "CA", "NO", "KR", "GB", "IE", "AU", "DE", "FR", "IT", "SE", "ES", "NL", "PL", "DK", "FI", "JP", "CZ",
  "AT", "BE", "CH", "PT", "HU", "SK", "SI", "HR", "RS", "RO", "EE", "LV", "LT", "IN", "CN", "SG", "MY", "TH",
  "PH", "NZ", "MX", "CL", "CO", "AE", "SA", "KW", "QA", "BH", "OM", "JO", "EG", "MA", "IL",
] as const;

export type CountryCode = (typeof COUNTRY_CODES)[number];

/** Default language for the IKEA search API when the client does not pass langCode. */
export const DEFAULT_LANG_CODE: Readonly<Record<CountryCode, string>> = {
  US: "en",
  CA: "en",
  NO: "no",
  KR: "ko",
  GB: "en",
  IE: "en",
  AU: "en",
  DE: "de",
  FR: "fr",
  IT: "it",
  SE: "sv",
  ES: "es",
  NL: "nl",
  PL: "pl",
  DK: "da",
  FI: "fi",
  JP: "ja",
  CZ: "cs",
  AT: "de",
  BE: "nl",
  CH: "de",
  PT: "pt",
  HU: "hu",
  SK: "sk",
  SI: "sl",
  HR: "hr",
  RS: "sr",
  RO: "ro",
  EE: "et",
  LV: "lv",
  LT: "lt",
  IN: "en",
  CN: "zh",
  SG: "en",
  MY: "en",
  TH: "th",
  PH: "en",
  NZ: "en",
  MX: "es",
  CL: "es",
  CO: "es",
  AE: "en",
  SA: "en",
  KW: "en",
  QA: "en",
  BH: "en",
  OM: "en",
  JO: "en",
  EG: "en",
  MA: "fr",
  IL: "he",
};

export function isCountryCode(value: string): value is CountryCode {
  return (COUNTRY_CODES as readonly string[]).includes(value);
}

/** Default search language for a country; "en" for countries outside the catalog. */
export function defaultLangCode(countryCode: string): string {
  return isCountryCode(countryCode) ? DEFAULT_LANG_CODE[countryCode] : "en";
}

/** "a, b and c". */
function phrase(items: readonly string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Each default search language with its countries: "en for US, CA, GB, IE and AU, no for NO, ko for KR". */
export const DEFAULT_LANG_TEXT = [...new Set(Object.values(DEFAULT_LANG_CODE))]
  .map((lang) => `${lang} for ${phrase(COUNTRY_CODES.filter((cc) => DEFAULT_LANG_CODE[cc] === lang))}`)
  .join(", ");
