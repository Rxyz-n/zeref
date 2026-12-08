import { Wrench as IconWrench } from "pulsoicon-react/icons/wrench";
import { useTranslation } from "react-i18next";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/overlay/dropdown-menu";
import { Button } from "@/components/ui/button";
import { DEV_STORAGE_KEY } from "@/components/widget/home/storage-overview";
import { languages } from "@/lib/i18n";
import { DEV_OS_KEY, isMac } from "@/lib/platform";

// Developer tools pinned to the bottom-left corner. Rendered in dev builds
// only, so its strings stay in English and skip i18next.
export function DevMenu() {
  const { i18n } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="fixed bottom-3 left-3 z-40 shadow-lg"
        >
          <IconWrench animated={false} />
          Dev menu
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8}>
        <DropdownMenuLabel>Language</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={i18n.resolvedLanguage}
          onValueChange={(code) => void i18n.changeLanguage(code)}
        >
          {languages.map(({ code, name }) => (
            <DropdownMenuRadioItem key={code} value={code}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>OS</DropdownMenuLabel>
        {/* Reloads, since the OS is read once on load. */}
        <DropdownMenuRadioGroup
          value={isMac ? "mac" : "windows"}
          onValueChange={(os) => {
            localStorage.setItem(DEV_OS_KEY, os);
            location.reload();
          }}
        >
          <DropdownMenuRadioItem value="windows">Windows</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="mac">macOS</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Storage</DropdownMenuLabel>
        {/* Reloads, since the choice is read once on load. */}
        <DropdownMenuRadioGroup
          value={localStorage.getItem(DEV_STORAGE_KEY) ?? "real"}
          onValueChange={(value) => {
            if (value === "real") localStorage.removeItem(DEV_STORAGE_KEY);
            else localStorage.setItem(DEV_STORAGE_KEY, value);
            location.reload();
          }}
        >
          <DropdownMenuRadioItem value="real">Real</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="half">
            Fake: 8.2 of 20 GB
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="full">
            Fake: 9.6 of 10 GB
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="bigQuota">
            Fake: 3.1 of 238 GB
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
