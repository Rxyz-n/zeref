---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
---

# React code

- Function components and hooks only. No class components.
- No inline (file-local) components, e.g. a helper `function Row()` at the bottom of a widget file. Write the JSX at the call site, or put a reusable component in `src/components/ui/`, `form/` or `overlay/` (see the Components section in ui.md). If one seems unavoidable, ask first.
- Follow the Rules of Hooks; oxlint enforces `react/rules-of-hooks`.
- Don't use `useEffect` to compute derived state. Compute it during render, or with `useMemo` if it is expensive.
- Don't wrap functions in `useCallback` by default; write a plain function. Use `useCallback` only when the function's identity matters: it is a dependency of a `useEffect`/`useMemo`, or it is passed to a `memo` component.
- Global and board state goes in Zustand stores (see docs/PLAN.md). Use local `useState` only for UI-only state.
- Props may pass through at most 3 levels (owner → middle → user, e.g. `BoardPage → Toolbar → BoardMenu`). Any deeper, read the value from a Zustand store instead.
- PixiJS rendering lives outside the React tree. React mounts the canvas and passes commands to it; never re-render React on every pointer move, pan or zoom.
- Never hard-code user-facing strings. Every visible string goes through i18next (`vi`, `en`, `ja`, `ru`). Exception: dev-only UI (e.g. the dev menu) stays in English.
- For `ja` translations, use the wording Japanese users actually see in common apps (Figma, Google, Apple, Microsoft in Japanese), not literal translations. Prefer established katakana loanwords where they are the norm (e.g. ズーム, レイヤー, エクスポート) and short UI forms (e.g. 削除, キャンセル, 保存).
- For `ru` translations, likewise use the wording of common apps in Russian (Google, Apple, Microsoft, Yandex), e.g. Отменить, Вставить, Правка, Вид. Write counts as "label: count" (`Добавлено файлов: {{count}}`) so one string fits every number; give `_one` and `_other` the same text.
- Import from other folders with the `@/` alias (`@/` = `src/`), never `../`. Use `./` only for files in the same folder.
- Formatting and import order come from Prettier (`npm run format`). Don't reorder imports by hand, and keep side-effect CSS imports in their current order.
