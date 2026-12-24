/**
 * The columns of a row of headline figures: as many as fit at 180 pixels each, so a phone shows
 * them in more than one row and a wide screen side by side. `min(100%, ...)` keeps a figure inside
 * a page narrower than that.
 */
export const FIGURE_COLUMNS = "repeat(auto-fit, minmax(min(100%, 180px), 1fr))";
