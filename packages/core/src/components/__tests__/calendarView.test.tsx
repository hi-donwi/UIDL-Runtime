import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RuntimeMessagesProvider } from "../../i18n/RuntimeMessagesProvider";
import { CalendarView } from "../CalendarView";

const SAMPLE_EVENTS = [
  { id: "e3", title: "Release Sync", start: "2026-12-31T10:00:00Z", end: "2026-12-31T11:00:00Z", status: "Confirmed", location: "Room A" },
  { id: "e2", title: "Design Review", start: "2026-12-30T14:00:00Z", location: "Meet" },
  { id: "e1", title: "Standup", start: "2026-12-30T09:00:00Z", status: "Scheduled" },
  { id: "e4", title: "TBD Item", start: "" },
];

describe("CalendarView (M2-U-R04a)", () => {
  it("renders events sorted chronologically and grouped by date with accessible roles", () => {
    render(
      <CalendarView
        title="Team Schedule"
        events={SAMPLE_EVENTS}
        locale="en-US"
        selectedEventId="e2"
      />,
    );

    expect(screen.getByRole("region", { name: "Team Schedule" })).toBeInTheDocument();
    expect(screen.getAllByRole("list")).toHaveLength(3);

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Standup"),
      expect.stringContaining("Design Review"),
      expect.stringContaining("Release Sync"),
      expect.stringContaining("TBD Item"),
    ]);
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");
    expect(buttons[0]).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Room A")).toBeInTheDocument();
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("Unscheduled")).toBeInTheDocument();
  });

  it("supports keyboard navigation with ArrowDown, ArrowUp, Home, End and selects events", () => {
    const onEventSelect = vi.fn();
    render(<CalendarView events={SAMPLE_EVENTS} locale="en-US" onEventSelect={onEventSelect} />);

    const buttons = screen.getAllByRole("button");
    buttons[0].focus();
    expect(buttons[0]).toHaveFocus();

    fireEvent.keyDown(buttons[0], { key: "ArrowDown" });
    expect(buttons[1]).toHaveFocus();

    fireEvent.keyDown(buttons[1], { key: "End" });
    expect(buttons[3]).toHaveFocus();

    fireEvent.keyDown(buttons[3], { key: "ArrowDown" });
    expect(buttons[0]).toHaveFocus();

    fireEvent.keyDown(buttons[0], { key: "ArrowUp" });
    expect(buttons[3]).toHaveFocus();

    fireEvent.keyDown(buttons[3], { key: "Home" });
    expect(buttons[0]).toHaveFocus();

    fireEvent.click(buttons[0]);
    expect(onEventSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "e1", title: "Standup" }));
  });

  it("renders localized empty states", () => {
    const { rerender } = render(<CalendarView events={[]} />);
    expect(screen.getByText("No scheduled events")).toBeInTheDocument();

    rerender(
      <RuntimeMessagesProvider locale="id">
        <CalendarView events={[]} />
      </RuntimeMessagesProvider>,
    );
    expect(screen.getByText("Tidak ada jadwal")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Jadwal agenda" })).toBeInTheDocument();
  });
});
