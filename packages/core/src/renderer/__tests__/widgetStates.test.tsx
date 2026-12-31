import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DescriptionList } from "../../components/DescriptionList";
import { Button, DataTable, Dialog, Sidebar, TextField } from "../../components/primitives";
import type { UIDLDocument } from "../../types";
import { UIDocumentRenderer } from "../UIDocumentRenderer";

const COLUMNS = [
  { key: "name", label: "Name", sortable: true },
  { key: "qty", label: "Quantity", format: "number" as const },
  { key: "note", label: "Note" },
];

describe("form controls", () => {
  it("ties help and error text to the control and says that it is required", () => {
    render(<TextField label="Email" help="Work address" error="Not an address" required />);
    const input = screen.getByRole("textbox", { name: /Email/ });

    expect(input).toHaveAccessibleDescription("Work address Not an address");
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("keeps a date that a date input cannot read in a text box", () => {
    render(<TextField aria-label="Due" valueType="date" value="next week" onChange={() => {}} />);
    expect(screen.getByLabelText("Due")).toHaveAttribute("type", "text");
  });

  it("turns a switch on a click and writes the new state", () => {
    const document: UIDLDocument = {
      version: "1.0.0",
      id: "switch",
      name: "Switch",
      state: { on: false },
      root: {
        id: "switch",
        type: "Switch",
        props: { "aria-label": "Alerts", checked: { $bind: "state.on" } },
        events: { onChange: [{ setState: { path: "on", value: null } }] },
      },
    };
    render(<UIDocumentRenderer document={document} />);
    const control = screen.getByRole("switch", { name: "Alerts" });

    fireEvent.click(control);
    expect(control).toHaveAttribute("aria-checked", "true");
    fireEvent.click(control);
    expect(control).toHaveAttribute("aria-checked", "false");
  });
});

describe("buttons and dialogs", () => {
  it("takes no second click while loading", () => {
    const onClick = vi.fn();
    render(<Button label="Save" loading onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Save" });

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(onClick).not.toHaveBeenCalled();
  });

  it("closes a dialog with Escape", () => {
    const onClose = vi.fn();
    render(<Dialog open title="Remove" onClose={onClose}>Sure?</Dialog>);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("DataTable", () => {
  const rows = [{ id: "1", name: "Bolt", qty: 4, note: "" }];

  it("sorts from a header only when something handles it", () => {
    const onSortChange = vi.fn();
    const { rerender } = render(<DataTable columns={COLUMNS} rows={rows} />);
    expect(screen.queryByRole("button", { name: "Name" })).toBeNull();

    rerender(<DataTable columns={COLUMNS} rows={rows} sortField="name" sortDirection="asc" onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(onSortChange).toHaveBeenCalledWith({ field: "name", dir: "desc" });
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
  });

  it("labels each cell so that a phone can stack the row", () => {
    const { container } = render(<DataTable columns={COLUMNS} rows={rows} showIndex={false} />);
    expect(container.querySelector("section")).toHaveClass("uidl-table-stack");
    expect(container.querySelector('td[data-label="Quantity"]')).toHaveClass("text-end");
  });

  it("does not claim to be empty while loading or after a failure", () => {
    const { rerender } = render(<DataTable columns={COLUMNS} status="loading" emptyMessage="Add a part" />);
    expect(screen.queryByText("Add a part")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Loading");

    rerender(<DataTable columns={COLUMNS} status="error" emptyMessage="Add a part" />);
    expect(screen.queryByText("Add a part")).toBeNull();

    rerender(<DataTable columns={COLUMNS} status="success" emptyMessage="Add a part" />);
    expect(screen.getByText("Add a part")).toBeInTheDocument();
  });
});

describe("shell and records", () => {
  it("opens a collapsed menu, and closes it on an entry or Escape", () => {
    render(
      <Sidebar collapsible brand="Acme">
        <button type="button">Orders</button>
      </Sidebar>,
    );
    const toggle = screen.getByRole("button", { name: "Menu" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Orders" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("lists facts as terms and descriptions and leaves out empty ones", () => {
    const { container } = render(
      <DescriptionList items={[{ label: "Status", value: "Paid", color: "green" }, { label: "Note", value: "" }]} />,
    );
    expect(container.querySelectorAll("dt")).toHaveLength(1);
    expect(container.querySelector("dd .uidl-badge")).toHaveTextContent("Paid");
  });
});

describe("DataTable value labels", () => {
  it("prints the label of a stored value and leaves other values as they are", () => {
    const columns = [{ key: "status", label: "Status", valueLabels: { draft: "Konsep" } }];
    const html = render(<DataTable columns={columns} rows={[{ id: "1", status: "draft" }, { id: "2", status: "constructor" }]} />).container.innerHTML;
    expect(html).toContain("Konsep");
    expect(html).toContain("constructor");
    expect(html).not.toContain(">draft<");
  });
});

describe("Button confirmation", () => {
  it("acts only after the reader confirms, and not after they cancel", () => {
    const onClick = vi.fn();
    render(<Button label="Revoke" variant="danger" confirm={{ title: "Revoke access?" }} onClick={onClick} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Revoke" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: "Revoke" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Revoke access?" });
    const buttons = dialog.querySelectorAll("button");
    fireEvent.click(buttons[buttons.length - 1]);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
