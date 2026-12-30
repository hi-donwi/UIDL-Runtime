import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  ApprovalDiff,
  ConversationThread,
  MissionTimeline,
  SourceCitations,
} from "../index.js";

describe("AI UI components (M3-U-R04b / U34 / U49 / U71)", () => {
  it("strips unsafe URLs and blocks revoked source links in SourceCitations", () => {
    const { container } = render(
      <SourceCitations
        audience="internal"
        sources={[
          { id: "s1", title: "Safe Doc", url: "https://example.com/doc", audience: "public" },
          { id: "s2", title: "JS Payload", url: "javascript:alert(1)", audience: "internal" },
          { id: "s3", title: "Data Payload", url: "data:text/html,<script>alert(1)</script>", audience: "internal" },
          { id: "s4", title: "Revoked Policy", url: "https://example.com/revoked", audience: "private", revoked: true },
        ]}
      />,
    );

    const safeLink = screen.getByRole("link", { name: "Safe Doc" });
    expect(safeLink).toHaveAttribute("href", "https://example.com/doc");
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.queryByRole("link", { name: "JS Payload" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Data Payload" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Link removed (unsafe URL).")).toHaveLength(2);

    expect(screen.queryByRole("link", { name: "Revoked Policy" })).not.toBeInTheDocument();
    expect(screen.getByText("Revoked")).toBeInTheDocument();
    expect(screen.getByText("Source revoked and unavailable.")).toBeInTheDocument();
    expect(container.querySelector('[data-revoked="true"]')).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("Revoked Policy");
    expect(container.innerHTML).not.toContain("https://example.com/revoked");
    expect(container.innerHTML).not.toContain("s4");
    expect(container.innerHTML).not.toContain("javascript:");
    expect(container.innerHTML).not.toContain("data:text/html");
  });

  it("renders Indonesian labels when locale is id", () => {
    render(
      <SourceCitations
        audience="internal"
        locale="id"
        sources={[{ id: "s1", title: "Kebijakan", audience: "private", revoked: true }]}
      />,
    );

    expect(screen.getByText("Sumber")).toBeInTheDocument();
    expect(screen.getByText("Privat")).toBeInTheDocument();
    expect(screen.getByText("Dicabut")).toBeInTheDocument();
    expect(screen.getByText("Sumber telah dicabut dan tidak tersedia.")).toBeInTheDocument();
  });

  it("escapes HTML in ConversationThread and attaches citations", () => {
    const xss = "<img src=x onerror=\"alert(1)\"><script>window.__xss=1</script>";
    const { container } = render(
      <ConversationThread
        aiMode="assist"
        audience="internal"
        messages={[
          { id: "m1", audience: "internal", role: "user", content: "Check invoice status" },
          {
            id: "m2",
            audience: "internal",
            role: "assistant",
            content: xss,
            createdAt: "2026-12-30T01:00:00Z",
            sources: [{ id: "c1", title: "Invoice Ledger", url: "https://example.com/inv", audience: "internal" }],
          },
          { id: "m3", audience: "internal", role: "system", content: "Audit logged" },
        ]}
      />,
    );

    expect(screen.getByRole("log", { name: "AI conversation" })).toBeInTheDocument();
    expect(screen.getByText(xss)).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "Invoice Ledger" })).toBeInTheDocument();
    expect(screen.getByText("System")).toBeInTheDocument();
  });

  it("renders explicit disabled state when aiMode is off", () => {
    render(
      <ConversationThread
        aiMode="off"
        messages={[{ id: "m1", audience: "internal", role: "assistant", content: "Should not appear" }]}
      />,
    );

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("AI assistant is turned off")).toBeInTheDocument();
    expect(screen.queryByText("Should not appear")).not.toBeInTheDocument();
  });

  it("requires explicit human action in ApprovalDiff and disables buttons when readOnly", () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();

    const { rerender } = render(
      <ApprovalDiff
        readOnly={false}
        sources={[{ id: "policy", title: "Credit policy", audience: "internal" }]}
        entries={[{ field: "creditLimit", before: 1000, after: 5000, risk: "high" }]}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );

    expect(onApprove).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
    expect(screen.getByText("creditLimit")).toBeInTheDocument();
    expect(screen.getByText("1000")).toBeInTheDocument();
    expect(screen.getByText("5000")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onApprove).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onReject).toHaveBeenCalledTimes(1);

    rerender(
      <ApprovalDiff
        readOnly
        entries={[{ field: "creditLimit", before: 1000, after: 5000, risk: "high" }]}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );

    const approveBtn = screen.getByRole("button", { name: "Approve" });
    const rejectBtn = screen.getByRole("button", { name: "Reject" });
    expect(approveBtn).toBeDisabled();
    expect(rejectBtn).toBeDisabled();
    expect(screen.getByText("Read-only view: approval actions are disabled.")).toBeInTheDocument();
    fireEvent.click(approveBtn);
    fireEvent.click(rejectBtn);
    expect(onApprove).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it("marks research and analysis steps as read-only in MissionTimeline", () => {
    const { container } = render(
      <MissionTimeline
        steps={[
          { stepId: "t1", title: "Scan orders", stepKind: "research", status: "completed", writeAllowed: true },
          { stepId: "t2", title: "Analyze variance", stepKind: "analysis", status: "running", writeAllowed: false },
          { stepId: "t3", title: "Post adjustment", stepKind: "action", status: "pending", writeAllowed: true },
          { stepId: "t4", title: "Manager approval", stepKind: "approval", status: "blocked", writeAllowed: false },
        ]}
      />,
    );

    expect(container.querySelector("[data-step-id=\"t1\"]")).toHaveAttribute("data-read-only", "true");
    expect(container.querySelector("[data-step-id=\"t2\"]")).toHaveAttribute("data-read-only", "true");
    expect(container.querySelector("[data-step-id=\"t3\"]")).toHaveAttribute("data-read-only", "false");
    expect(container.querySelector("[data-step-id=\"t4\"]")).toHaveAttribute("data-read-only", "true");
    expect(screen.getAllByText("Read-only")).toHaveLength(3);
    expect(screen.getByText("Write allowed")).toBeInTheDocument();
  });
});
