import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import notFoundImage from "@/assets/not-found.svg";
import { Button } from "@/components/ui/button";

// Any URL the router doesn't know, such as a mistyped link.
export default function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-zinc-900 bg-grid px-8 text-center text-zinc-100">
      {/* Decorative: the title says it. */}
      <img src={notFoundImage} alt="" className="h-auto w-full max-w-sm" />
      <h1 className="text-[1.625rem] font-semibold">{t("notFound.title")}</h1>
      <p className="max-w-md text-[0.8125rem] text-zinc-400">
        {t("notFound.description")}
      </p>
      <Button variant="outline" tone="primary" size="lg" asChild>
        <Link to="/" replace>
          {t("notFound.backHome")}
        </Link>
      </Button>
    </main>
  );
}
