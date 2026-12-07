import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { en } from "@/locales/en";
import { ja } from "@/locales/ja";
import { ru } from "@/locales/ru";
import { vi } from "@/locales/vi";

// Each language's name in its own language, so it reads the same in every locale.
export const languages = [
  { code: "en", name: "English" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "ja", name: "日本語" },
  { code: "ru", name: "Русский" },
] as const;

// The language the user picked, saved by the home page's language select.
export const LANGUAGE_KEY = "language";

// The user's pick if any, else the browser language when supported,
// English otherwise.
const browserLng = navigator.language.toLowerCase().split("-")[0];
const lng =
  languages.find(
    (l) => l.code === (localStorage.getItem(LANGUAGE_KEY) ?? browserLng),
  )?.code ?? "en";

// Keep <html lang> in sync, including the initial language.
i18n.on("languageChanged", (code) => {
  document.documentElement.lang = code;
});

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    vi: { translation: vi },
    ja: { translation: ja },
    ru: { translation: ru },
  },
  lng,
  fallbackLng: "en",
  // React already escapes rendered strings.
  interpolation: { escapeValue: false },
});

declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}

export default i18n;
