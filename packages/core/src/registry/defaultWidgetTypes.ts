/**
 * The types of the widgets in the default registry, in its order, without the widgets
 * themselves: for code that reads a document and must not load a component.
 *
 * `defaults.ts` holds the widgets, and a test keeps the two lists equal.
 */
export const DEFAULT_WIDGET_TYPES: readonly string[] = [
  "Container", "Row", "Column", "Stack", "Spacer", "Divider",
  "Text", "Icon", "Image", "Button", "Badge",
  "TextField", "Checkbox", "Switch", "Slider", "Select", "Textarea", "RadioGroup", "Form",
  "ListView", "GridView", "DataTable", "PageBar", "Chart", "KanbanBoard", "TreeView",
  "Sidebar", "Navbar", "Toolbar", "Drawer", "Panel", "Popover", "Dialog", "Snackbar",
  "QRCode", "Barcode", "DataMatrix",
  "FileUpload", "RichText", "CalendarView", "DescriptionList",
  "custom",
];
