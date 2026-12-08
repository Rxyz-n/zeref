import { CircleX as IconDismissCircle } from "pulsoicon-react/icons/circle-x";
import { ClipboardPaste as IconClipboardPaste } from "pulsoicon-react/icons/clipboard-paste";
import { Copy as IconCopy } from "pulsoicon-react/icons/copy";
import { Crop as IconCrop } from "pulsoicon-react/icons/crop";
import { Grid2X2 as IconGrid } from "pulsoicon-react/icons/grid-2x2";
import { Lock as IconLock } from "pulsoicon-react/icons/lock";
import { Pin as IconPin } from "pulsoicon-react/icons/pin";
import { Pipette as IconEyedropper } from "pulsoicon-react/icons/pipette";
import { Plus as IconAdd } from "pulsoicon-react/icons/plus";
import { RotateCw as IconRotate } from "pulsoicon-react/icons/rotate-cw";
import { Scissors as IconCut } from "pulsoicon-react/icons/scissors";
import { Search as IconSearch } from "pulsoicon-react/icons/search";
import { Trash as IconDelete } from "pulsoicon-react/icons/trash";
import { TrianglesCenterlineDashedHorizontal as IconFlip } from "pulsoicon-react/icons/triangles-centerline-dashed-horizontal";

import { Checkbox } from "@/components/form/checkbox";
import { Input } from "@/components/form/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/form/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/form/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/overlay/alert-dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/overlay/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/overlay/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/overlay/tooltip";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/cn";

// Temporary showcase for the Button component. Strings are not i18n'd yet.
const variants = ["solid", "outline", "ghost", "link"] as const;
const tones = ["primary", "secondary", "destructive"] as const;
const sizes = ["sm", "default", "lg"] as const;
const buttonSizes = [...sizes, "xl", "2xl"] as const;
// Toolbar sits on zinc-800, so ghost hover/press go one step lighter.
// Radius is concentric: rounded-lg (8px) toolbar - p-1 (4px) = rounded-sm (4px).
const toolbarButton = "rounded-sm hover:bg-zinc-700 active:bg-zinc-600";

export default function ShowcasePage() {
  return (
    <main className="min-h-dvh bg-zinc-900 p-8 text-zinc-100">
      <h1 className="mb-8 text-2xl font-semibold text-iris-400">Zeref</h1>

      <section className="space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Button</h2>

        {variants.flatMap((variant) =>
          tones.map((tone) => (
            <div
              key={`${variant}-${tone}`}
              className="flex flex-wrap items-center gap-3"
            >
              <span className="w-36 font-mono text-xs text-zinc-400">
                {variant} {tone}
              </span>
              {buttonSizes.map((size) => (
                <Button key={size} variant={variant} tone={tone} size={size}>
                  Button {size}
                </Button>
              ))}
              <Button variant={variant} tone={tone}>
                <IconAdd animated={false} />
                Add image
              </Button>
              <Button
                variant={variant}
                tone={tone}
                size="icon"
                aria-label="Add"
              >
                <IconAdd animated={false} />
              </Button>
              <Button variant={variant} tone={tone} disabled>
                Disabled
              </Button>
            </div>
          )),
        )}

        <div className="flex flex-wrap items-center gap-3">
          <span className="w-24 font-mono text-xs text-zinc-400">toolbar</span>
          <div className="flex gap-1 rounded-lg bg-zinc-800 p-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Crop"
                >
                  <IconCrop animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="C">Crop</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Flip"
                >
                  <IconFlip animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="H">Flip</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Rotate"
                >
                  <IconRotate animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="R">Rotate</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Eyedropper"
                >
                  <IconEyedropper animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="I">Eyedropper</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Grid"
                >
                  <IconGrid animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent shortcut="Ctrl '">Grid</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={toolbarButton}
                  aria-label="Pin"
                >
                  <IconPin animated={false} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Pin</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Lock"
                  aria-pressed="true"
                  className={cn(toolbarButton, "text-iris-400")}
                >
                  <IconLock animated={false} solid />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Lock</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="w-24 font-mono text-xs text-zinc-400">asChild</span>
          <Button asChild>
            <a href="#">Link as button</a>
          </Button>
          <Button aria-invalid="true" variant="outline">
            aria-invalid
          </Button>
        </div>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Input</h2>
        {(["default", "ghost"] as const).map((variant) => (
          <div
            key={variant}
            className={cn(
              "flex flex-wrap items-center gap-3",
              // Ghost fields live on toolbars, so show them on zinc-800.
              variant === "ghost" && "w-fit rounded-lg bg-zinc-800 p-1 pr-3",
            )}
          >
            <span className="w-24 font-mono text-xs text-zinc-400">
              {variant}
            </span>
            {sizes.map((size) => (
              <Input
                key={size}
                variant={variant}
                size={size}
                placeholder={`Input ${size}`}
                className="w-40"
              />
            ))}
            <Input
              variant={variant}
              defaultValue="Disabled"
              disabled
              className="w-40"
            />
            <Input
              variant={variant}
              defaultValue="aria-invalid"
              aria-invalid="true"
              className="w-40"
            />
          </div>
        ))}
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">InputGroup</h2>
        {sizes.map((size) => (
          <div key={size} className="flex flex-wrap items-center gap-3">
            <span className="w-24 font-mono text-xs text-zinc-400">{size}</span>
            <InputGroup size={size} className="w-48">
              <InputGroupAddon>
                <IconSearch animated={false} />
              </InputGroupAddon>
              <InputGroupInput placeholder="Search" />
              <InputGroupAddon>
                <InputGroupButton aria-label="Clear">
                  <IconDismissCircle animated={false} solid />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
            <InputGroup size={size} className="w-24">
              <InputGroupInput
                defaultValue="32"
                inputMode="numeric"
                className="text-right font-mono tabular-nums"
              />
              <InputGroupAddon>px</InputGroupAddon>
            </InputGroup>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <span className="w-24 font-mono text-xs text-zinc-400">states</span>
          <InputGroup className="w-24">
            <InputGroupInput
              defaultValue="50"
              disabled
              className="text-right font-mono tabular-nums"
            />
            <InputGroupAddon>%</InputGroupAddon>
          </InputGroup>
          <InputGroup className="w-24">
            <InputGroupInput
              defaultValue="999"
              aria-invalid="true"
              className="text-right font-mono tabular-nums"
            />
            <InputGroupAddon>%</InputGroupAddon>
          </InputGroup>
        </div>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Checkbox</h2>
        <div className="flex flex-wrap items-center gap-6 text-[0.8125rem]">
          <label className="flex items-center gap-2">
            <Checkbox />
            Unchecked
          </label>
          <label className="flex items-center gap-2">
            <Checkbox defaultChecked />
            Checked
          </label>
          <label className="flex items-center gap-2">
            <Checkbox disabled />
            Disabled
          </label>
          <label className="flex items-center gap-2">
            <Checkbox defaultChecked disabled />
            Checked disabled
          </label>
          <label className="flex items-center gap-2">
            <Checkbox aria-invalid="true" />
            aria-invalid
          </label>
        </div>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Separator</h2>
        <div className="w-80 space-y-3 text-[0.8125rem]">
          <p>Above</p>
          <Separator />
          <p>Below</p>
        </div>
        <div className="flex h-5 items-center gap-3 text-[0.8125rem]">
          <span>Left</span>
          <Separator orientation="vertical" />
          <span>Middle</span>
          <Separator orientation="vertical" />
          <span>Right</span>
        </div>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Dialog</h2>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline">Export…</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Export Board</DialogTitle>
              <DialogDescription>
                Save every image and its position to a .pur file.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Cancel</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button>Export</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">AlertDialog</h2>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline">Delete Board…</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this board?</AlertDialogTitle>
              <AlertDialogDescription>
                All images on the board will be removed. You can't undo this.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction tone="destructive">Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">DropdownMenu</h2>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">Edit</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem>
              <IconCut animated={false} />
              Cut
              <DropdownMenuShortcut>Ctrl X</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem>
              <IconCopy animated={false} />
              Copy
              <DropdownMenuShortcut>Ctrl C</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              <IconClipboardPaste animated={false} />
              Paste
              <DropdownMenuShortcut>Ctrl V</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked>
              Show Grid
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem>Snap to Grid</DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Zoom</DropdownMenuLabel>
            <DropdownMenuRadioGroup value="100">
              <DropdownMenuRadioItem value="50">50%</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="100">100%</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="200">200%</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger inset>Arrange</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>Bring to Front</DropdownMenuItem>
                <DropdownMenuItem>Send to Back</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">
              <IconDelete animated={false} />
              Delete
              <DropdownMenuShortcut>Del</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </section>
      <section className="mt-12 space-y-6">
        <h2 className="text-sm font-medium text-zinc-400">Select</h2>
        <div className="flex flex-wrap items-center gap-3">
          {sizes.map((size) => (
            <Select key={size} defaultValue="32">
              <SelectTrigger size={size} className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["8", "16", "32", "64", "128"].map((value) => (
                  <SelectItem key={value} value={value}>
                    {value} px
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ))}
          <Select>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Blend mode" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Darken</SelectLabel>
                <SelectItem value="multiply">Multiply</SelectItem>
                <SelectItem value="darken">Darken</SelectItem>
              </SelectGroup>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>Lighten</SelectLabel>
                <SelectItem value="screen">Screen</SelectItem>
                <SelectItem value="lighten">Lighten</SelectItem>
                <SelectItem value="add" disabled>
                  Add
                </SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select disabled defaultValue="a">
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">Disabled</SelectItem>
            </SelectContent>
          </Select>
          <Select>
            <SelectTrigger aria-invalid="true" className="w-28">
              <SelectValue placeholder="aria-invalid" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="a">A</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>
    </main>
  );
}
