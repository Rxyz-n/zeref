import { liveQuery } from "dexie";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker, useNavigate, useParams } from "react-router";
import { toast } from "sonner";

import { mountBoardCanvas } from "@/canvas";
import type { ImageAsset } from "@/canvas/image-asset";
import type { Camera } from "@/canvas/viewport";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/overlay/alert-dialog";
import { CanvasContextMenu } from "@/components/widget/context-menu/canvas-context-menu";
import { GapInput } from "@/components/widget/gap-input";
import { GroupStyleBar } from "@/components/widget/group-style-bar";
import { MiniMode } from "@/components/widget/mini-mode";
import { GifPlaybackBar } from "@/components/widget/playback/gif-playback-bar";
import { VideoPlaybackBar } from "@/components/widget/playback/video-playback-bar";
import { TextStyleBar } from "@/components/widget/text-style-bar";
import { showUploadToast } from "@/components/widget/upload/upload-toast";
import { isMediaType, withMediaType } from "@/lib/dom";
import { DEFAULT_GRID } from "@/lib/grid";
import i18n from "@/lib/i18n";
import { formatSize } from "@/lib/size";
import { Hierarchy } from "@/pages/board/hierarchy";
import { Toolbar } from "@/pages/board/toolbar";
import { errorMessage } from "@/services/request";
import { loadAsset } from "@/storage/assets";
import {
  boardGrid,
  boardMedia,
  boardName,
  boardSettings,
  DOC_VERSION,
  docVersion,
  openBoardDoc,
  setBoardGrid,
} from "@/storage/board-doc";
import {
  loadView,
  saveCamera,
  saveGridView,
  saveThumbnail,
} from "@/storage/boards";
import { cleanUpAssets, removeStill } from "@/storage/cleanup";
import { db } from "@/storage/db";
import { useBoardStore } from "@/stores/board";

// Ms the view stays still before it is saved.
const CAMERA_SAVE_DELAY = 500;
// Ms without changes before the thumbnail is made again.
const THUMBNAIL_DELAY = 3000;
// Id of the toast shown while the board's changes can't be saved.
const SAVE_FAILED_TOAST = "save-failed";
// Batches with more files or bytes than these ask first.
const CONFIRM_FILES = 200;
const CONFIRM_BYTES = 1024 ** 3;

// Big images take a while to decode, so show progress until they appear.
async function addFilesNow(files: File[], at?: { x: number; y: number }) {
  const { canvas } = useBoardStore.getState();
  if (!canvas) return;
  const controller = new AbortController();
  const progress = showUploadToast(
    files.map((file) => file.name),
    () => controller.abort(),
  );
  const added = await canvas.addImages(
    files,
    at,
    (i) => progress.setStatus(i, "processing"),
    (i, ok, error) =>
      progress.setStatus(
        i,
        ok ? "success" : "error",
        error && errorMessage(error),
      ),
    controller.signal,
  );
  // Unmounted while decoding.
  if (useBoardStore.getState().canvas !== canvas) progress.dismiss();
  else progress.finish(added);
}

export default function BoardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { boardId } = useParams() as { boardId: string };
  const hostRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // Set when the board can't stay open, so leaving asks nothing.
  const mustLeave = useRef(false);
  // Why the board can't be shown, in a dialog that leads to the home page;
  // null while it can.
  const [gone, setGone] = useState<{ title: string; reason: string } | null>(
    null,
  );

  // A large batch waiting for the user to confirm it. Kept while the dialog
  // closes, so its text doesn't change as it fades out.
  const [toConfirm, setToConfirm] = useState<{
    files: File[];
    at?: { x: number; y: number };
    size: number;
    open: boolean;
  } | null>(null);

  // Adds the files, after asking when there are many or they are large.
  const addFiles = useCallback(
    (files: File[], at?: { x: number; y: number }) => {
      const size = files.reduce((sum, file) => sum + file.size, 0);
      if (files.length > CONFIRM_FILES || size > CONFIRM_BYTES) {
        setToConfirm({ files, at, size, open: true });
      } else void addFilesNow(files, at);
    },
    [],
  );

  // Opens the board: loads its doc, the assets of its items and where it
  // was last viewed, then mounts the canvas. Saves the name, grid, view and
  // thumbnail as they change; says so when the board doesn't exist or stops
  // existing (deleted in another tab, or the site's data cleared). Goes to
  // the home page, saying nothing, when another tab opens the board.
  useEffect(() => {
    let closed = false;
    // Undoes what has been set up so far.
    const cleanups: (() => void)[] = [];
    // Keeps the first reason.
    const leave = (reason: string, title = t("board.notFound")) =>
      setGone((prev) => prev ?? { title, reason });
    void (async () => {
      // A failed write is retried on every change: one toast, replaced
      // while it keeps failing and closed once a write succeeds.
      const source = await openBoardDoc(
        boardId,
        (failed) => {
          if (failed) {
            toast.error(t("board.saveFailed"), { id: SAVE_FAILED_TOAST });
          } else toast.dismiss(SAVE_FAILED_TOAST);
        },
        () => leave(t("board.missing")),
        () => {
          if (closed) return;
          mustLeave.current = true;
          void navigate("/", { replace: true });
        },
      );
      if (!source) {
        if (!closed) leave(t("board.missing"));
        return;
      }
      // Leaving drops the undo history, so what only it used goes, once the
      // board's last changes are written.
      cleanups.push(() => cleanUpAssets(source.close()));
      // Left while opening: another tab opening the board waits for this.
      if (closed) {
        for (const cleanup of cleanups) cleanup();
        return;
      }
      const { doc } = source;
      if (docVersion(doc) > DOC_VERSION) {
        leave(t("board.newerVersion"), t("board.cannotOpen"));
        return;
      }
      const assetIds = new Set(
        boardMedia(doc).flatMap((item) =>
          // Text uses no asset.
          item.get("type") === "text" ? [] : [item.get("assetId") as string],
        ),
      );
      const assets = new Map<string, ImageAsset>();
      const [view, board] = await Promise.all([
        loadView(boardId),
        db.boards.get(boardId),
        ...[...assetIds].map(async (id) => {
          const asset = await loadAsset(id);
          if (asset) assets.set(id, asset);
        }),
      ]);
      if (closed) {
        for (const cleanup of cleanups) cleanup();
        return;
      }

      // Leaving when the board is deleted in another tab.
      const meta = liveQuery(() => db.boards.get(boardId)).subscribe(
        (board) => {
          if (!board) leave(t("board.deleted"));
        },
      );
      cleanups.push(() => meta.unsubscribe());

      // The name and the grid's look are saved in the doc. Showing the grid
      // and snapping are this device's.
      const settings = boardSettings(doc);
      useBoardStore.setState({
        boardId,
        name: boardName(doc),
        grid: { ...DEFAULT_GRID, ...view?.grid, ...boardGrid(doc) },
      });
      const onSettings = () => {
        const name = boardName(doc);
        if (name !== useBoardStore.getState().name) {
          useBoardStore.setState({ name });
        }
        const grid = { ...useBoardStore.getState().grid, ...boardGrid(doc) };
        if (
          JSON.stringify(grid) !== JSON.stringify(useBoardStore.getState().grid)
        ) {
          useBoardStore.setState({ grid });
        }
      };
      settings.observe(onSettings);
      cleanups.push(() => settings.unobserve(onSettings));

      let cameraTimer = 0;
      let pendingCamera: Camera | null = null;
      const flushCamera = () => {
        clearTimeout(cameraTimer);
        if (pendingCamera) void saveCamera(boardId, pendingCamera);
        pendingCamera = null;
      };

      const canvas = mountBoardCanvas(
        hostRef.current!,
        { doc, assets, camera: view?.camera },
        {
          onZoomChange: (zoom) => useBoardStore.setState({ zoom }),
          onHistoryChange: (canUndo, canRedo) =>
            useBoardStore.setState({ canUndo, canRedo }),
          onGrayscaleChange: (grayscale) =>
            useBoardStore.setState({ grayscale }),
          onItemCountChange: (itemCount) =>
            useBoardStore.setState({ itemCount }),
          onItemsChange: (items) => useBoardStore.setState({ items }),
          onSelectionChange: (ids, units) =>
            useBoardStore.setState({
              selectedCount: ids.length,
              selectedIds: new Set(ids),
              selectedUnits: new Set(units),
            }),
          onGapInputChange: (gapInput) => useBoardStore.setState({ gapInput }),
          onPlaybackChange: (playback) => useBoardStore.setState({ playback }),
          onSelectedGroupChange: (selectedGroup) =>
            useBoardStore.setState({ selectedGroup }),
          onSelectedTextChange: (selectedText) =>
            useBoardStore.setState({ selectedText }),
          onTextToolChange: (textTool) => useBoardStore.setState({ textTool }),
          onPasteFiles: (files, at) => addFiles(files, at),
          onCameraChange: (next) => {
            pendingCamera = next;
            clearTimeout(cameraTimer);
            cameraTimer = window.setTimeout(flushCamera, CAMERA_SAVE_DELAY);
          },
          onStillReplaced: (assetId, position) =>
            removeStill(boardId, assetId, position),
        },
      );
      useBoardStore.setState({ canvas });
      canvas.setGrid(useBoardStore.getState().grid);
      const unsubscribe = useBoardStore.subscribe((state, prev) => {
        if (state.grid !== prev.grid) {
          canvas.setGrid(state.grid);
          setBoardGrid(doc, state.grid);
          const { visible, snap } = state.grid;
          if (visible !== prev.grid.visible || snap !== prev.grid.snap) {
            void saveGridView(boardId, { visible, snap });
          }
        }
        if (state.name !== prev.name && state.name !== boardName(doc)) {
          settings.set("name", state.name);
        }
        if (state.flipped !== prev.flipped) canvas.setFlipped(state.flipped);
      });

      // The thumbnail is made again a while after this tab changed the
      // board, and when leaving it. Also on opening, when changes came after
      // it: the page may have closed before it was saved (a reload, for one).
      let thumbnailTimer = 0;
      let thumbnailStale =
        !!board && board.updatedAt > (board.thumbUpdatedAt ?? 0);
      // Only the latest render is saved: an earlier one still decoding its
      // images may finish after it, showing items since deleted.
      let thumbnailRun = 0;
      const updateThumbnail = () => {
        clearTimeout(thumbnailTimer);
        if (!thumbnailStale) return;
        thumbnailStale = false;
        const run = ++thumbnailRun;
        void canvas
          .thumbnail()
          .then((thumb) => {
            if (run === thumbnailRun) return saveThumbnail(boardId, thumb);
          })
          .catch((error) => console.error(error));
      };
      const onUpdate = (
        _update: Uint8Array,
        _origin: unknown,
        _doc: unknown,
        transaction: { local: boolean },
      ) => {
        if (!transaction.local) return;
        thumbnailStale = true;
        clearTimeout(thumbnailTimer);
        thumbnailTimer = window.setTimeout(updateThumbnail, THUMBNAIL_DELAY);
      };
      doc.on("update", onUpdate);
      if (thumbnailStale) {
        thumbnailTimer = window.setTimeout(updateThumbnail, THUMBNAIL_DELAY);
      }
      const onVisibilityChange = () => {
        if (document.visibilityState !== "hidden") return;
        flushCamera();
        updateThumbnail();
      };
      document.addEventListener("visibilitychange", onVisibilityChange);

      cleanups.unshift(() => {
        document.removeEventListener("visibilitychange", onVisibilityChange);
        doc.off("update", onUpdate);
        flushCamera();
        // Text changes not yet recorded are dropped, as leaving warned: the
        // thumbnail shows the board as saved.
        canvas.cancelTextEdit();
        // Reads the board before it is destroyed.
        updateThumbnail();
        unsubscribe();
        canvas.destroy();
      });
    })();
    return () => {
      closed = true;
      for (const cleanup of cleanups) cleanup();
      // The next board starts from fresh state.
      useBoardStore.setState(useBoardStore.getInitialState(), true);
    };
  }, [boardId, addFiles, navigate, t]);

  // Leaving while text has changes not yet recorded asks first, with the
  // browser's own prompt: they are lost on leaving.
  const hasTextChanges = useCallback(
    () =>
      !mustLeave.current &&
      (useBoardStore.getState().canvas?.hasTextChanges() ?? false),
    [],
  );
  const blocker = useBlocker(hasTextChanges);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(t("board.leaveWithTextChanges"))) blocker.proceed();
    else blocker.reset();
  }, [blocker, t]);
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasTextChanges()) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasTextChanges]);

  // Drop image and video files anywhere on the page to add them to the board.
  useEffect(() => {
    // dragenter/dragleave fire for every child element, so count the depth.
    let depth = 0;
    const hasFiles = (e: DragEvent) =>
      e.dataTransfer?.types.includes("Files") ?? false;
    // File names aren't readable until drop, but MIME types are. Some
    // browsers report an empty type while dragging; let those through and
    // filter on drop.
    const hasMedia = (e: DragEvent) =>
      [...(e.dataTransfer?.items ?? [])].some(
        (item) =>
          item.kind === "file" && (item.type === "" || isMediaType(item.type)),
      );
    const onDragEnter = (e: DragEvent) => {
      if (!hasMedia(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      // Always cancel for files, or the browser opens the file in the tab.
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (!hasMedia(e)) e.dataTransfer!.dropEffect = "none";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasMedia(e)) return;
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
      const files = [...e.dataTransfer!.files]
        .map(withMediaType)
        .filter((file) => isMediaType(file.type));
      if (files.length) addFiles(files, { x: e.clientX, y: e.clientY });
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    document.addEventListener("dragenter", onDragEnter, { signal });
    document.addEventListener("dragover", onDragOver, { signal });
    document.addEventListener("dragleave", onDragLeave, { signal });
    document.addEventListener("drop", onDrop, { signal });
    return () => listeners.abort();
  }, [addFiles]);

  return (
    <>
      <CanvasContextMenu onUploadFiles={(files, at) => addFiles(files, at)}>
        <main
          ref={hostRef}
          className="h-dvh overflow-hidden bg-zinc-900 select-none"
        />
      </CanvasContextMenu>
      <Toolbar onUploadFiles={(files) => addFiles(files)} />
      <Hierarchy />
      <GapInput />
      <GifPlaybackBar />
      <VideoPlaybackBar />
      <GroupStyleBar />
      <TextStyleBar />
      <MiniMode />
      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-xl border-2 border-dashed border-iris-400 bg-iris-500/10 text-[1.0625rem] font-medium text-zinc-100">
          {t("board.dropToAdd")}
        </div>
      )}
      {/* Its only way out is the home page, Escape included. */}
      <AlertDialog
        open={gone !== null}
        onOpenChange={() => {
          mustLeave.current = true;
          void navigate("/", { replace: true });
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{gone?.title}</AlertDialogTitle>
            <AlertDialogDescription>{gone?.reason}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction>{t("board.backHome")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={toConfirm?.open ?? false}
        onOpenChange={(open) =>
          setToConfirm((prev) => prev && { ...prev, open })
        }
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("board.confirmAddTitle", {
                count: toConfirm?.files.length ?? 0,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("board.confirmAddDescription", {
                size: formatSize(toConfirm?.size ?? 0, i18n.language),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("board.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                toConfirm && void addFilesNow(toConfirm.files, toConfirm.at)
              }
            >
              {t("board.confirmAdd")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
