/*
 * Meridian's form measurements, as style objects the recipe compilers can share.
 *
 * The Meridian reference documents in `templates/src/meridian/meridianLayout.ts` have always carried
 * these, but the compilers are held to a dependency guard that forbids importing anything from
 * templates (`compiler/__tests__/dependencyGuard.test.ts`) — so they grew a second, thinner set
 * of their own and the generated screens came out visibly tighter than the reference: rows with
 * no height and no vertical padding, no rule between fields, no card, and a page title flush
 * against the viewport edge.
 *
 * The measurements are not demo data, so they belong in core next to `meridian-theme.css` and
 * `theme/meridianPreset.ts`, where both paths can reach them. Each constant names the upstream
 * file it reproduces.
 *
 *   FormContainer   w-form (600px) card, `border rounded-lg shadow-lg mx-4`, gray-25 page
 *   FormHeader      h-row-large (3.5rem), px-4, text-xl font-semibold, border-b
 *   SectionHeader   px-4 py-2.5, text-sm font-semibold, border-b
 */

const BORDER = "{primitives.color.border}";
const TEXT_SECONDARY = "{primitives.color.text-secondary}";

/** FormContainer's page: the card is centred on the page ground, not flush to it. */
export const MERIDIAN_FORM_PAGE_STYLE = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  width: "w-full",
  minHeight: "min-h-full",
  background: "{primitives.color.surface}",
  paddingTop: "pt-4",
  fontSize: "text-base",
} as const;

/** A full-width form (FormContainer's `useFullWidth`, used when the document has a line table). */
export const MERIDIAN_FORM_PAGE_FULL_STYLE = {
  display: "flex",
  flexDirection: "column",
  width: "w-full",
  minHeight: "min-h-full",
  background: "{primitives.color.surface}",
  fontSize: "text-base",
} as const;

/** FormContainer — the one place in Meridian where border, radius and shadow are all used. */
export const MERIDIAN_FORM_SHELL_STYLE = {
  display: "flex",
  flexDirection: "column",
  margin: "mb-4",
  background: "{primitives.color.surface-elevated}",
  borderWidth: "border",
  borderColor: BORDER,
  borderRadius: "rounded-lg",
  shadow: "{primitives.shadow.lg}",
} as const;

/** FormHeader — the in-page title bar. */
export const MERIDIAN_FORM_HEADER_STYLE = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "px-4 py-2",
  minHeight: "min-h-row-large",
  borderWidth: "border-b",
  borderColor: BORDER,
} as const;

/** SectionHeader */
export const MERIDIAN_SECTION_HEADER_STYLE = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "px-4 py-2.5",
  background: "{primitives.color.surface}",
  borderWidth: "border-b",
  borderColor: BORDER,
  fontSize: "text-sm",
  fontWeight: 600,
  color: TEXT_SECONDARY,
} as const;

/** CommonForm's footer: actions right-aligned in a `p-4` strip below the last row. */
export const MERIDIAN_FORM_FOOTER_STYLE = {
  display: "flex",
  justifyContent: "end",
  alignItems: "center",
  gap: "gap-2",
  padding: "p-4",
} as const;
