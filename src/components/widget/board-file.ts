import { toast } from "sonner";

import { downloadBlob } from "@/lib/dom";
import { toErrorResponse } from "@/lib/error";
import i18n from "@/lib/i18n";
import { errorMessage } from "@/services/request";

export const BOARD_FILE_EXTENSION = ".zeref";

// Exports the board as a .zeref file and downloads it, with a toast while
// it is made, or on failure.
export async function exportBoard(boardId: string, name: string) {
  const id = toast.loading(i18n.t("boardFile.exporting", { name }));
  try {
    const { exportBoardFile } = await import("@/storage/board-file");
    const file = await exportBoardFile(boardId);
    downloadBlob(file.file, `${file.name}${BOARD_FILE_EXTENSION}`);
    toast.dismiss(id);
  } catch (error) {
    console.error(error);
    toast.error(i18n.t("boardFile.exportFailed", { name }), { id });
  }
}

// Imports the .zeref files as new boards, one after another, with a toast
// each showing how far it is, then how it went.
export async function importBoards(files: File[]) {
  const { importBoardFile } = await import("@/storage/board-file");
  for (const file of files) {
    const id = toast.loading(
      i18n.t("boardFile.importing", { name: file.name }),
    );
    try {
      const { name, missing } = await importBoardFile(file, (done, total) => {
        if (!total) return;
        toast.loading(i18n.t("boardFile.importing", { name: file.name }), {
          id,
          description: i18n.t("boardFile.progress", { done, count: total }),
        });
      });
      toast.success(i18n.t("boardFile.imported", { name }), {
        id,
        description: missing
          ? i18n.t("boardFile.missing", { count: missing })
          : undefined,
      });
    } catch (cause) {
      const error = toErrorResponse(cause);
      if (error.reason === "unknown") console.error(cause);
      toast.error(i18n.t("boardFile.importFailed", { name: file.name }), {
        id,
        description: errorMessage(error),
      });
    }
  }
}
