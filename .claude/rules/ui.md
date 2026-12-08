---
paths:
  - "src/**/*.tsx"
  - "src/styles/**/*.css"
---

# UI and styling

## Theme

- **Dark theme only.** No light mode, no `dark:` variants, no theme toggle.
- **No pure dark.** Never use `#000`, `bg-black` as a surface. Pure black is harsh next to images and makes the UI look flat.
  - `zinc` is the only neutral scale. Never use `slate`, `gray`, `neutral` or `stone`; they are removed from the theme. Our `zinc` is overridden in `src/styles/index.css` with a slight iris tint.
  - Surfaces use the `zinc` scale: `zinc-900` (app background), `zinc-800` (panels, toolbars), `zinc-700` (hover, borders).
  - Text: `zinc-100` for primary text, `zinc-400` for muted text. Never use pure white (`#fff`, `text-white`); it is glaring on dark UI. `white` and `black` are removed from the theme.
- Keep the chrome neutral gray. Artists judge image colors on this app, so tinted or saturated surfaces are not allowed.

## Accent color

- The accent is the custom `iris` scale (cool violet, `iris-400` = `#8b7cff`) defined in `src/styles/index.css`.
- Use it sparingly: selection outlines, transform handles, focus rings, and the main action button.
- On dark surfaces: `iris-400`/`iris-300` for text, icons, outlines and focus rings; `iris-600` with `iris-50` text for filled buttons, darkening to `iris-700` while pressed (a lighter state fails contrast); `iris-500/15` or `iris-950` for selected/hover backgrounds.
- Text must meet WCAG AA contrast (4.5:1, or 3:1 for large text and icons).

## Tailwind

- Style with Tailwind classes. Use inline `style` only for runtime values (positions, sizes, user-picked colors).
- Use theme tokens. No arbitrary hex values in classes (`bg-[#1c1e22]`); add a token to `@theme` first if one is missing.
- Fonts: `font-sans` (Be Vietnam Pro) for UI, `font-mono` (JetBrains Mono) plus `tabular-nums` for numbers such as zoom %, coordinates and sizes.
- `font-sans` is a temporary mix: Be Vietnam Pro for Latin and Vietnamese, with Noto Sans JP as the fallback for Japanese and Cyrillic (Russian) glyphs. Be Vietnam Pro has neither, and Japanese fonts have weaker Latin and Vietnamese. Fontsource splits Noto Sans JP by `unicode-range`, so browsers only download the subsets the page uses. If the mix looks uneven, switch the whole stack to one font that covers all four languages (Noto Sans JP does; M PLUS 2 has no Cyrillic).
- Vietnamese has stacked diacritics: don't use `leading-none` or tight line-heights on text that may be Vietnamese.
- Arbitrary size values use rem, never px: `text-[0.8125rem]`, not `text-[13px]` (rem = px / 16). Prefer a built-in theme step when one fits. Tailwind's own `px` keyword for 1px hairlines (`border`, `translate-y-px`) is fine.

## Typography and sizing (macOS HIG)

Sizes follow Apple's macOS Human Interface Guidelines, treating 1pt as 1 CSS px. The app is a dense desktop tool, so use the macOS scale, not iOS.

- Type scale. Pick the style by role, not by eye:

  | macOS style | Size | Class                            | Use                                                    |
  | ----------- | ---- | -------------------------------- | ------------------------------------------------------ |
  | Large Title | 26px | `text-[1.625rem]`                | Empty states, onboarding only                          |
  | Title 1     | 22px | `text-[1.375rem]`                | Dialog or page title                                   |
  | Title 2     | 17px | `text-[1.0625rem]`               | Section title in large panels                          |
  | Title 3     | 15px | `text-[0.9375rem]`               | Sub-section title                                      |
  | Headline    | 13px | `text-[0.8125rem] font-semibold` | Panel headers, group labels                            |
  | Body        | 13px | `text-[0.8125rem]`               | Default UI text: menu items, inputs, panels            |
  | Callout     | 12px | `text-xs`                        | Regular buttons, dense lists                           |
  | Subheadline | 11px | `text-[0.6875rem]`               | Small (`sm`) buttons, secondary labels, shortcut hints |

- Button labels sit one step below macOS (regular 12px, small 11px) because Be Vietnam Pro renders larger than SF Pro at the same size.
- 11px is the floor. Apple's 10pt Footnote/Caption is too small for Vietnamese diacritics, so don't go below 11px.
- Weights: regular for body, `font-medium` for controls, `font-semibold` for headings. Avoid `font-bold` in UI chrome.
- Control heights: 24px small (`h-6`), 28px regular (`h-7`), 32px large (`h-8`). Toolbar icon buttons are 28px (`size-7`). Keep the pointer hit area at least 28×28px; for smaller visuals, extend the hit area with padding or a pseudo-element.
- Spacing sits on a 4px grid (Tailwind steps). Use multiples of 8px (`2`, `4`, `6`) between groups and 4px (`1`) between tightly related items.
- Corner radii are concentric: a nested element's radius = parent radius − the padding between them (e.g. `rounded-lg` 8px panel with `p-1` 4px padding → `rounded-sm` 4px children).

## Motion (macOS)

macOS motion is quick and quiet: controls react instantly, and only things that appear, disappear or move get animated.

- Press and hover: instant color change only. No scale, translate or transition on `:active`; macOS controls don't move when clicked.
- Never animate keyboard-triggered actions (tool shortcuts, menu toggles, focus moves).
- Menus, context menus and selects open instantly with no animation and close with a short fade (about 150ms).
- Popovers fade in with a slight scale (0.95 → 1) from their anchor (`transform-origin` at the trigger), 150–200ms ease-out.
- Dialogs and sheets fade in with a slight scale from the center, 200–250ms ease-out (0.25s is the macOS default). Exits are faster than enters.
- Tooltips show after a delay; once one is open, neighbouring tooltips show instantly with no animation.
- Direct manipulation (drag, pan, zoom, resize on the canvas) follows the pointer 1:1 with no easing or lag.
- Animate only `transform`, `opacity` and colors. Never `transition-all`. Use CSS transitions over keyframes so animations can be interrupted.
- Respect Reduce Motion: under `motion-reduce:` replace movement and scale with a plain fade.

## Focus and keyboard (macOS)

- Buttons and other controls show the focus ring only for keyboard focus (`focus-visible:`). Text fields show it whenever they are focused.
- The ring follows macOS: about 3px wide, drawn outside the control, following its corner radius, with no gap: `focus-visible:ring-3 focus-visible:ring-iris-400`. It appears instantly; never transition the ring.
- Tab order follows visual order. No positive `tabindex`.
- In dialogs, Return triggers the default button and Escape cancels or closes. Space activates the focused button.
- Dialogs and popovers move focus inside on open and return it to the trigger on close (Radix does this; don't break it).

## Controls (macOS)

- Cursor: buttons, toolbar items, menus and tabs use the arrow cursor (`cursor-default`). Use `cursor-pointer` only for real links.
- Hover: only borderless controls (`ghost`, toolbar items) get a hover background. Filled and bordered buttons don't change on hover; they darken while pressed (`active:`).
- One default button per dialog or view: the filled `iris` button, placed rightmost in the button row with Cancel to its left. A destructive action is never the default button.
- Labels are verbs. English uses title case ("Add Image"), Vietnamese uses sentence case ("Thêm ảnh"). Add an ellipsis (`…`, U+2026) when the action needs more input before it runs ("Export…").
- Disabled controls use the `disabled` attribute (not only styling): dimmed, no hover, not focusable.
- Toggle buttons use `aria-pressed`; the on state uses the `solid` icon tinted `iris-400`.
- Show keyboard shortcuts in menus (right-aligned) and tooltips, in Subheadline size and `zinc-400`, with the platform's modifiers (`⌘ ⇧ ⌥ ⌃` on macOS, `Ctrl Shift Alt` elsewhere).

## Icons

- Use PulsoIcon ([pulsoicon.com](https://pulsoicon.com)) only, importing each icon from its own module: `import { Crop as IconCrop } from "pulsoicon-react/icons/crop";`. Not from the package root, which re-exports every icon and makes Vite pre-bundle all of them in dev. No other icon packs, no hand-drawn SVG icons.
- Icons are drawn on a 24-unit grid and take their size from the button's or the parent's `size-*` class; don't set `size` per icon.
- Outline for normal state, `solid` for active/toggled-on state (e.g. lock, pin, grid enabled): `<IconGrid animated={false} solid={grid.visible} />`.
- Icons are static: pass `animated={false}` to every icon (PulsoIcon has no global switch). Keep the default stroke; don't add stroke classes per icon.
- The canvas can't render React: build SVG markup from the icon's shapes in `pulsoicon-core/icons/<name>` (see `PLACEHOLDER_ICON` in `canvas/board-image.ts`).
- Icon-only buttons need an `aria-label`.

## Components

- Build interactive primitives (dialogs, menus, popovers, tooltips) on Radix UI / shadcn/ui, not from scratch.
- Copy component source from shadcn/ui or Radix into the matching folder below; don't run the shadcn CLI.
- Components live in `src/components/`, one folder per kind:
  - `ui/`: basic building blocks (Button, Separator).
  - `form/`: fields and form controls (Input, InputGroup, NumberInput, Select, Checkbox).
  - `overlay/`: anything that floats above the page (Dialog, AlertDialog, DropdownMenu, Popover, Tooltip, Toaster).
  - `widget/`: app-specific pieces built from the above, which may read stores and hold logic (Toolbar, BoardMenu, UploadUrlDialog).
  - `ui/`, `form/` and `overlay/` are generic and reusable: no stores, no app logic.
- Install a package only when the component truly needs it, for example a Radix primitive for focus trapping, positioning or keyboard navigation. If a few lines of local code do the job, write them instead of adding a dependency.
- Already installed and used as in shadcn: `class-variance-authority` (variants), `cn` from `src/lib/cn.ts` (clsx + tailwind-merge), `@radix-ui/react-slot` (`asChild`).
- After copying, rewrite the code to fit this app's config:
  - Replace shadcn theme tokens (`bg-background`, `text-foreground`, `bg-primary`, `border-input`, `ring-ring`, ...) with `zinc-*` and `iris-*` classes, following the Theme and Accent color rules above.
  - Remove light-mode styles and every `dark:` variant.
  - Translate comments to English and move user-facing strings to i18next.
  - Run `npm run format`.
- Every interactive element must be keyboard reachable and show a visible focus ring (see Focus and keyboard).
