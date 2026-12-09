// Board files (.zeref), to back up and share a board (docs/DONE.md, "File
// board .zeref"): a zip of `board.json`, the board's doc as JSON, and
// `assets/<hash>.<ext>`, the original file of each asset its items use.
// Entries are stored uncompressed: images and videos are compressed already.
// Loaded on demand: zod and text's limits (with PixiJS) stay out of the home
// page's bundle.

import { generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";
import { z } from "zod";

import {
  FONT_SIZE_MAX,
  TEXT_BACKGROUND,
  TEXT_MAX_LENGTH,
} from "@/canvas/board-text";
import { resolveParents } from "@/canvas/groups";
import { compare } from "@/canvas/history-fields";
import { VARIANT_SIDE } from "@/canvas/image-asset";
import { importAsset } from "@/canvas/import-asset";
import { extensionOfType, mediaTypeFromName } from "@/lib/dom";
import { AppError, isQuotaError } from "@/lib/error";
import {
  DEFAULT_GRID,
  GRID_MAJOR_EVERY_MAX,
  GRID_SIZE_MAX,
  GRID_SIZE_MIN,
} from "@/lib/grid";
import { readZip, writeZip, type ZipEntry, type ZipInput } from "@/lib/zip";

import { blobStore } from "./blob-store";
import {
  BOARD_NAME_MAX,
  boardDownscaleImages,
  boardGrid,
  boardItems,
  boardMedia,
  boardName,
  boardSettings,
  DEFAULT_BOARD_NAME,
  DOC_VERSION,
  docVersion,
  DOWNSCALE_IMAGES_KEY,
  setBoardGrid,
} from "./board-doc";
import { addBoard, loadStoredDoc } from "./boards";
import { holdRefs } from "./cleanup";
import { db } from "./db";

const BOARD_JSON = "board.json";
const ASSETS_DIR = "assets/";
// Says the JSON is a board file's.
const FORMAT = "zeref";
// Zip bomb guards: entries the zip may have, and largest board.json.
const MAX_ENTRIES = 100_000;
const MAX_JSON_SIZE = 64 * 1024 * 1024;
// Farther from the origin than this, in board px, an item counts as lost
// and is brought next to the others (docs/PLAN.md, "Lõi canvas").
const FAR = 1_000_000;
// Gap between the items brought back, and from the others.
const PLACE_GAP = 64;

// The board's file, and a name for it without the extension: the board's
// name with characters file systems refuse replaced.
export async function exportBoardFile(boardId: string) {
  const doc = await loadStoredDoc(boardId);
  try {
    const name = boardName(doc);
    const json: BoardFile = {
      format: FORMAT,
      docVersion: docVersion(doc),
      settings: {
        name,
        grid: boardGrid(doc),
        downscaleImages: boardDownscaleImages(doc),
      },
      items: [...boardItems(doc).entries()].map(([id, map]) => ({
        id,
        ...map.toJSON(),
      })),
    };
    const assetIds = new Set(
      boardMedia(doc)
        .filter((item) => item.get("type") !== "text")
        .map((item) => item.get("assetId") as string),
    );
    // Assets missing from storage are left out: their items stay, as
    // placeholders, as on the board.
    const assets = await db.transaction("r", db.assets, db.blobs, async () => {
      const found: ZipInput[] = [];
      for (const id of assetIds) {
        const meta = await db.assets.get(id);
        const blob = await blobStore.get(`${id}:original`);
        if (!meta || !blob) continue;
        const extension = extensionOfType(meta.mime);
        found.push({
          name: `${ASSETS_DIR}${id}${extension ? `.${extension}` : ""}`,
          data: blob,
        });
      }
      return found;
    });
    const file = await writeZip([
      {
        name: BOARD_JSON,
        data: new Blob([JSON.stringify(json)], { type: "application/json" }),
      },
      ...assets,
    ]);
    const fileName =
      name.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim() || "board";
    return { file, name: fileName };
  } finally {
    doc.destroy();
  }
}

// Imports the board file as a new board, whatever board it came from.
// `onProgress` fires before each asset is read, with how many are done.
// Resolves to the new board's name and the number of its assets neither
// read from the file nor on this device: their items stay, as placeholders. Rejects with "invalidBoardFile",
// "newerBoardFile" or "quotaExceeded".
export async function importBoardFile(
  file: Blob,
  onProgress: (done: number, total: number) => void,
) {
  const entries = await readZip(file, MAX_ENTRIES).catch((cause) => {
    throw new AppError("invalidBoardFile", 0, { cause });
  });
  const board = await readBoardJson(
    entries.find((entry) => entry.name === BOARD_JSON),
  );
  const items = board.items;

  const assetIds = new Set(
    items.flatMap((item) => ("assetId" in item ? [item.assetId] : [])),
  );
  // The entry's name only finds the asset and its type; the asset's id is
  // its contents' hash, made again (docs/PLAN.md, "Bảo mật").
  const assetEntries = entries.filter((entry) => {
    if (!entry.name.startsWith(ASSETS_DIR)) return false;
    const base = entry.name.slice(ASSETS_DIR.length).split(".")[0];
    return assetIds.has(base);
  });
  // Imported assets, kept from cleanups until the board that uses them is
  // stored.
  const imported = new Set<string>();
  const release = holdRefs(() => imported);
  try {
    const maxTextureSide = getMaxTextureSide();
    for (const [i, entry] of assetEntries.entries()) {
      onProgress(i, assetEntries.length);
      try {
        const source = await entry.blob(mediaTypeFromName(entry.name) ?? "");
        const asset = await importAsset(source, maxTextureSide, false);
        imported.add(asset.id);
      } catch (error) {
        if (isQuotaError(error)) {
          throw new AppError("quotaExceeded", 0, { cause: error });
        }
        console.error(error);
      }
    }
    onProgress(assetEntries.length, assetEntries.length);
    // Missing from the file, unreadable, or not what its name says: fine
    // when this device has it already.
    let missing = 0;
    for (const assetId of assetIds) {
      if (imported.has(assetId)) continue;
      if (await db.assets.get(assetId)) imported.add(assetId);
      else missing++;
    }

    const doc = new Y.Doc();
    fillDoc(doc, board);
    try {
      await addBoard(doc);
    } catch (error) {
      if (isQuotaError(error)) {
        throw new AppError("quotaExceeded", 0, { cause: error });
      }
      throw error;
    } finally {
      doc.destroy();
    }
    return { name: board.settings.name, missing };
  } finally {
    release();
  }
}

// The board in `entry`, validated; items that aren't valid are dropped.
async function readBoardJson(entry: ZipEntry | undefined) {
  if (!entry || entry.size > MAX_JSON_SIZE) {
    throw new AppError("invalidBoardFile");
  }
  let data: unknown;
  try {
    data = JSON.parse(await (await entry.blob()).text());
  } catch (cause) {
    throw new AppError("invalidBoardFile", 0, { cause });
  }
  const parsed = boardFileSchema.safeParse(data);
  if (!parsed.success) {
    throw new AppError("invalidBoardFile", 0, { cause: parsed.error });
  }
  if (parsed.data.docVersion > DOC_VERSION) {
    throw new AppError("newerBoardFile");
  }
  const ids = new Set<string>();
  const items: ItemData[] = [];
  for (const raw of parsed.data.items) {
    const item = itemSchema.safeParse(raw);
    if (!item.success || ids.has(item.data.id)) continue;
    ids.add(item.data.id);
    items.push(item.data);
  }
  return { ...parsed.data, items };
}

// Writes the board into the empty `doc`. Fixes what the app would trip on:
// parents that are missing or loop (made roots, as the board does), keys
// of the layer order (made again, in the same order), and positions that
// aren't numbers or are too far off (brought next to the other items).
function fillDoc(doc: Y.Doc, board: Awaited<ReturnType<typeof readBoardJson>>) {
  const { settings, items } = board;
  const parents = resolveParents(
    items.map((item) => ({
      id: item.id,
      isGroup: item.type === "group",
      parentId: item.parentId ?? null,
    })),
  );
  const children = new Map<string | null, ItemData[]>();
  for (const item of items) {
    const parent = parents.get(item.id)!;
    const list = children.get(parent);
    if (list) list.push(item);
    else children.set(parent, [item]);
  }
  const keys = new Map<string, string>();
  for (const list of children.values()) {
    list.sort((a, b) =>
      compare(a.z, b.z) === 0 ? compare(a.id, b.id) : compare(a.z, b.z),
    );
    const made = generateNKeysBetween(null, null, list.length);
    for (const [i, item] of list.entries()) keys.set(item.id, made[i]);
  }
  const positions = placeItems(items.filter((item) => item.type !== "group"));

  // Older apps would misread groups and text even if the file says
  // otherwise.
  const version = Math.max(
    board.docVersion,
    items.some((item) => item.type === "group") ? 2 : 1,
    items.some((item) => item.type === "text") ? 3 : 1,
  );
  const docItems = boardItems(doc);
  doc.transact(() => {
    const docSettings = boardSettings(doc);
    docSettings.set("name", settings.name);
    if (version > 1) docSettings.set("version", version);
    setBoardGrid(doc, settings.grid);
    if (settings.downscaleImages) docSettings.set(DOWNSCALE_IMAGES_KEY, true);
    for (const item of items) {
      const { id, ...fields } = item;
      const map = new Y.Map<unknown>();
      const values: Record<string, unknown> = {
        ...fields,
        parentId: parents.get(id)!,
        z: keys.get(id)!,
        ...positions.get(id),
      };
      if (fields.type === "text") {
        values.backgroundColor ??= fields.background ?? TEXT_BACKGROUND;
      }
      for (const [key, value] of Object.entries(values)) {
        if (value !== undefined) map.set(key, value);
      }
      docItems.set(id, map);
    }
  });
}

// Each item's position: as in the file when it is a number near enough
// the origin, else in a row to the right of the other items.
function placeItems(items: Exclude<ItemData, { type: "group" }>[]) {
  const placed = (value: unknown): value is number =>
    typeof value === "number" && Math.abs(value) <= FAR;
  // Half the diagonal of the item's frame: how far it reaches from its
  // center at any rotation.
  const reach = (item: (typeof items)[number]) =>
    Math.hypot(item.frame.width * item.sx, item.frame.height * item.sy) / 2;
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const lost: typeof items = [];
  const positions = new Map<string, { x: number; y: number }>();
  for (const item of items) {
    const { x, y } = item;
    if (!placed(x) || !placed(y)) {
      lost.push(item);
      continue;
    }
    positions.set(item.id, { x, y });
    const r = reach(item);
    left = Math.min(left, x - r);
    right = Math.max(right, x + r);
    top = Math.min(top, y - r);
    bottom = Math.max(bottom, y + r);
  }
  const anyPlaced = right >= left;
  let next = anyPlaced ? right + PLACE_GAP : 0;
  const y = anyPlaced ? (top + bottom) / 2 : 0;
  for (const item of lost) {
    const r = reach(item);
    positions.set(item.id, { x: next + r, y });
    next += 2 * r + PLACE_GAP;
  }
  return positions;
}

// The GPU's largest texture side, from a WebGL context made for the
// question, as the board's renderer reports it.
function getMaxTextureSide() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  if (!gl) return VARIANT_SIDE.display;
  const side = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return side;
}

// The doc's fields (see canvas/history-fields.ts), with the ranges the app
// works in. Fields older boards may lack are optional, as when the board
// reads them; playback settings get their defaults.
const finite = z.number();
const length = z.number().min(0).max(FAR);
const unit = z.number().min(0).max(1);
const scale = z
  .number()
  .refine((value) => value !== 0 && Math.abs(value) <= FAR);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
// UUIDs; not `__proto__`, which `toJSON` of the items' map would mangle.
const id = z
  .string()
  .regex(/^[\w-]{1,64}$/)
  .refine((value) => value !== "__proto__");
const name = z.string().max(1000);
// Checked by `placeItems`, which moves what isn't a number in range.
const coordinate = z.unknown();

const base = {
  id,
  // Made again on import, in the same order.
  z: z.string().max(1000).catch(""),
  parentId: id.nullish(),
  name: name.optional(),
};
const placed = {
  ...base,
  x: coordinate,
  y: coordinate,
  sx: scale,
  sy: scale,
  rotation: finite,
  frame: z.object({ width: length, height: length }),
  radii: z.tuple([length, length, length, length]),
  grayscale: z.boolean(),
  opacity: unit,
};
const mediaSchema = z.object({
  ...placed,
  type: z.enum(["image", "video"]),
  assetId: z.string().regex(/^[0-9a-f]{64}$/),
  content: z.object({
    x: finite,
    y: finite,
    rotation: finite,
    sx: scale,
    sy: scale,
  }),
  loop: z.boolean().default(true),
  speed: z.number().positive().max(100).default(1),
  muted: z.boolean().default(true),
  volume: unit.default(1),
  position: z.number().min(0).max(1e9).default(0),
});
const textSchema = z.object({
  ...placed,
  type: z.literal("text"),
  text: z.string().max(TEXT_MAX_LENGTH),
  resize: z.enum(["auto-width", "auto-height", "fixed"]),
  fontSize: z.number().positive().max(FONT_SIZE_MAX),
  color,
  background: color.nullable().default(null),
  backgroundColor: color.optional(),
  align: z.enum(["left", "center", "right"]),
  verticalAlign: z.enum(["top", "middle", "bottom"]),
  bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  underline: z.boolean().default(false),
});
const groupSchema = z.object({
  ...base,
  type: z.literal("group"),
  opacity: unit.optional(),
  gapX: length.optional(),
  gapY: length.optional(),
  rowWidth: length.optional(),
  wrapGap: length.optional(),
  fill: color.optional(),
  fillOpacity: unit.optional(),
  stroke: color.optional(),
  strokeWidth: length.optional(),
  radius: length.optional(),
  paddingX: length.optional(),
  paddingY: length.optional(),
});
const itemSchema = z.discriminatedUnion("type", [
  mediaSchema,
  textSchema,
  groupSchema,
]);
type ItemData = z.infer<typeof itemSchema>;

// Items are checked one by one, so one the app can't read drops alone.
// Settings out of range fall back to the defaults.
const boardFileSchema = z.object({
  format: z.literal(FORMAT),
  docVersion: z.number().int().min(1),
  settings: z.object({
    name: z
      .string()
      .transform((value) => value.slice(0, BOARD_NAME_MAX))
      .catch(DEFAULT_BOARD_NAME),
    grid: z.object({
      size: z
        .number()
        .min(GRID_SIZE_MIN)
        .max(GRID_SIZE_MAX)
        .catch(DEFAULT_GRID.size),
      majorEvery: z
        .number()
        .int()
        .min(0)
        .max(GRID_MAJOR_EVERY_MAX)
        .catch(DEFAULT_GRID.majorEvery),
      color: color.catch(DEFAULT_GRID.color),
      opacity: unit.catch(DEFAULT_GRID.opacity),
    }),
    downscaleImages: z.boolean().catch(false),
  }),
  items: z.array(z.unknown()),
});
type BoardFile = z.input<typeof boardFileSchema>;
