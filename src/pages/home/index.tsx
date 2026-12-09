import { liveQuery } from "dexie";
import { Import as IconImport } from "pulsoicon-react/icons/import";
import { Languages as IconLanguage } from "pulsoicon-react/icons/languages";
import { Plus as IconAdd } from "pulsoicon-react/icons/plus";
import { Search as IconSearch } from "pulsoicon-react/icons/search";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import noBoardsImage from "@/assets/no-boards.svg";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/form/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/form/select";
import { Button } from "@/components/ui/button";
import {
  BOARD_FILE_EXTENSION,
  importBoards,
} from "@/components/widget/board-file";
import { BoardCard } from "@/components/widget/home/board-card";
import { NewBoardDialog } from "@/components/widget/home/new-board-dialog";
import { StorageOverview } from "@/components/widget/home/storage-overview";
import { LANGUAGE_KEY, languages } from "@/lib/i18n";
import { db, type BoardMeta } from "@/storage/db";

type Sort = "updated" | "created" | "name";

// Types browsers give board files while dragged.
const BOARD_FILE_TYPES = new Set([
  "",
  "application/zip",
  "application/x-zip-compressed",
]);

// Lists the boards, newest edit first, kept up to date across tabs. Search
// filters by name in memory; sorting by date uses the table's indexes.
// .zeref files picked with Import or dropped on the page become new boards.
export default function HomePage() {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [creating, setCreating] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Undefined until loaded.
  const [boards, setBoards] = useState<BoardMeta[]>();
  // Kept up to date as any tab changes the boards.
  useEffect(() => {
    const subscription = liveQuery(() =>
      sort === "name"
        ? db.boards.toArray()
        : db.boards
            .orderBy(sort === "updated" ? "updatedAt" : "createdAt")
            .reverse()
            .toArray(),
    ).subscribe({
      next: setBoards,
      error: (error) => console.error(error),
    });
    return () => subscription.unsubscribe();
  }, [sort]);
  // Drop .zeref files anywhere on the page to import them.
  useEffect(() => {
    // dragenter/dragleave fire for every child element, so count the depth.
    let depth = 0;
    const hasFiles = (e: DragEvent) =>
      e.dataTransfer?.types.includes("Files") ?? false;
    // File names aren't readable until drop, but MIME types are: browsers
    // know .zeref as no type, or as a zip at most. Filtered on drop.
    const hasBoardFiles = (e: DragEvent) =>
      [...(e.dataTransfer?.items ?? [])].some(
        (item) => item.kind === "file" && BOARD_FILE_TYPES.has(item.type),
      );
    const onDragEnter = (e: DragEvent) => {
      if (!hasBoardFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      // Always cancel for files, or the browser opens the file in the tab.
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (!hasBoardFiles(e)) e.dataTransfer!.dropEffect = "none";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasBoardFiles(e)) return;
      if (--depth <= 0) {
        depth = 0;
        setDragging(false);
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = [...e.dataTransfer!.files].filter((file) =>
        file.name.toLowerCase().endsWith(BOARD_FILE_EXTENSION),
      );
      if (files.length) void importBoards(files);
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    document.addEventListener("dragenter", onDragEnter, { signal });
    document.addEventListener("dragover", onDragOver, { signal });
    document.addEventListener("dragleave", onDragLeave, { signal });
    document.addEventListener("drop", onDrop, { signal });
    return () => listeners.abort();
  }, []);
  const collator = new Intl.Collator(i18n.language, { numeric: true });
  const needle = query.trim().toLocaleLowerCase();
  const shown = (boards ?? []).filter((board) =>
    board.name.toLocaleLowerCase().includes(needle),
  );
  if (sort === "name") shown.sort((a, b) => collator.compare(a.name, b.name));

  return (
    <main className="min-h-dvh bg-zinc-900 bg-grid text-zinc-100">
      <header className="border-b border-zinc-700 bg-zinc-900">
        <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-4 px-8 py-4">
          <h1 className="text-lg font-semibold text-zinc-100">Zeref</h1>
          <Select
            value={i18n.resolvedLanguage}
            onValueChange={(code) => {
              localStorage.setItem(LANGUAGE_KEY, code);
              void i18n.changeLanguage(code);
            }}
          >
            <SelectTrigger aria-label={t("home.language")}>
              <IconLanguage animated={false} />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {languages.map(({ code, name }) => (
                <SelectItem key={code} value={code}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>
      <div className="mx-auto max-w-[90rem] p-8">
        <div className="mb-8 flex gap-4">
          <StorageOverview />
        </div>
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <InputGroup size="lg" className="w-full sm:w-auto sm:flex-1">
            <InputGroupAddon>
              <IconSearch />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={t("home.search")}
              placeholder={t("home.search")}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </InputGroup>
          <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
            <SelectTrigger
              size="lg"
              aria-label={t("home.sortBy")}
              className="flex-1 sm:w-40 sm:flex-none"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated">{t("home.sortUpdated")}</SelectItem>
              <SelectItem value="created">{t("home.sortCreated")}</SelectItem>
              <SelectItem value="name">{t("home.sortName")}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="lg"
            tone="secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <IconImport animated={false} className="size-4" />
            {t("boardFile.import")}
          </Button>
          <Button
            variant="solid"
            size="lg"
            tone="primary"
            onClick={() => setCreating(true)}
          >
            <IconAdd className="size-4" />
            {t("home.newBoard")}
          </Button>
        </div>
        {boards !== undefined && boards.length === 0 && (
          <div className="flex flex-col items-center pt-16">
            <img
              src={noBoardsImage}
              alt=""
              className="mb-4 h-auto w-full max-w-52"
            />
            <p className="mb-2 text-xl font-semibold text-zinc-300">
              {t("home.empty")}
            </p>
            <Button
              variant="outline"
              tone="primary"
              size="lg"
              onClick={() => setCreating(true)}
            >
              <IconAdd className="size-4" />
              {t("home.newBoard")}
            </Button>
          </div>
        )}
        {boards !== undefined && boards.length > 0 && shown.length === 0 && (
          <p className="pt-16 text-center text-[0.8125rem] text-zinc-400">
            {t("home.noResults", { query: query.trim() })}
          </p>
        )}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
          {shown.map((board) => (
            <BoardCard key={board.id} board={board} />
          ))}
        </div>
      </div>
      <NewBoardDialog open={creating} onOpenChange={setCreating} />
      <input
        ref={fileInputRef}
        type="file"
        accept={BOARD_FILE_EXTENSION}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          // Reset so picking the same file again still fires `change`.
          e.currentTarget.value = "";
          if (files.length) void importBoards(files);
        }}
      />
      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-xl border-2 border-dashed border-iris-400 bg-iris-500/10 text-[1.0625rem] font-medium text-zinc-100">
          {t("boardFile.dropToImport")}
        </div>
      )}
    </main>
  );
}
