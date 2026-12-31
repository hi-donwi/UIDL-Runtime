import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RuntimeMessagesProvider } from "../../i18n/RuntimeMessagesProvider";
import { FileUpload } from "../FileUpload";
import { isFileActionAllowed, normalizeQuarantineStatus } from "../fileUploadUtils";

describe("FileUpload (M2-U-R04a)", () => {
  it("displays accepted types, max size, progress, and never uploads on render", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onFileSelect = vi.fn();

    render(
      <FileUpload
        label="Attachments"
        accept={[".pdf", "image/*"]}
        maxSizeBytes={2048}
        progress={45}
        onFileSelect={onFileSelect}
      />,
    );

    expect(screen.getByText("Attachments")).toBeInTheDocument();
    expect(screen.getByText("Accepted: .pdf, image/*")).toBeInTheDocument();
    expect(screen.getByText("Max size: 2.0 KB")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "45");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(onFileSelect).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("renders all quarantine status badges and disables preview/download unless clean", () => {
    const onFileAction = vi.fn();
    render(
      <FileUpload
        files={[
          { id: "f1", name: "pending.pdf", size: 100, status: "pending_scan" },
          { id: "f2", name: "suspect.pdf", size: 200, status: "quarantined" },
          { id: "f3", name: "bad.exe", size: 300, status: "rejected" },
          { id: "f4", name: "unknown.pdf", size: 400, status: "unexpected_state" },
          { id: "f5", name: "ok.pdf", size: 500, status: "clean", url: "https://files.example/ok.pdf" },
        ]}
        onFileAction={onFileAction}
      />,
    );

    expect(screen.getAllByText("Pending scan")).toHaveLength(2);
    expect(screen.getByText("Quarantined")).toBeInTheDocument();
    expect(screen.getByText("Rejected")).toBeInTheDocument();
    expect(screen.getByText("Clean")).toBeInTheDocument();

    const previews = screen.getAllByRole("button", { name: "Preview" });
    const downloads = screen.getAllByRole("button", { name: "Download" });
    for (let i = 0; i < 4; i += 1) {
      expect(previews[i]).toBeDisabled();
      expect(downloads[i]).toBeDisabled();
      fireEvent.click(downloads[i]);
    }
    expect(onFileAction).not.toHaveBeenCalled();

    expect(previews[4]).toBeEnabled();
    expect(downloads[4]).toBeEnabled();
    fireEvent.click(downloads[4]);
    expect(onFileAction).toHaveBeenCalledWith({
      action: "download",
      file: { id: "f5", name: "ok.pdf", size: 500, status: "clean", url: "https://files.example/ok.pdf" },
    });
  });

  it("strips unsafe javascript/data URLs from clean file action payloads", () => {
    const onFileAction = vi.fn();
    render(
      <FileUpload
        files={[{ id: "f1", name: "note.txt", status: "clean", url: "javascript:alert(1)" }]}
        onFileAction={onFileAction}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(onFileAction).toHaveBeenCalledWith({
      action: "preview",
      file: { id: "f1", name: "note.txt", status: "clean" },
    });
  });

  it("validates disallowed file type and oversized files on selection", () => {
    const onFileSelect = vi.fn();
    const { container } = render(
      <FileUpload accept={[".pdf"]} maxSizeBytes={100} onFileSelect={onFileSelect} />,
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const valid = new File(["ok"], "doc.pdf", { type: "application/pdf" });
    const badType = new File(["hi"], "evil.exe", { type: "application/octet-stream" });
    const tooLarge = new File([new Uint8Array(250)], "big.pdf", { type: "application/pdf" });

    fireEvent.change(input, { target: { files: [valid, badType, tooLarge] } });

    expect(onFileSelect).toHaveBeenCalledWith({
      accepted: [{ name: "doc.pdf", size: 2, type: "application/pdf", file: valid }],
      rejected: [
        { name: "evil.exe", size: 2, type: "application/octet-stream", reason: "INVALID_TYPE" },
        { name: "big.pdf", size: 250, type: "application/pdf", reason: "FILE_TOO_LARGE" },
      ],
    });
    // The bytes themselves arrive, so a host can send them.
    expect(onFileSelect.mock.calls[0][0].accepted[0].file).toBe(valid);
    expect(screen.getByText(/evil\.exe: File type is not allowed/)).toBeInTheDocument();
    expect(screen.getByText(/big\.pdf: File exceeds max size/)).toBeInTheDocument();
  });

  it("ties its error to the file input", () => {
    render(<FileUpload label="Attachments" error="Choose a file" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a file");
    const input = screen.getByLabelText("Attachments");
    expect(input).toHaveAccessibleDescription("Choose a file");
    expect(input).toBeInvalid();
  });

  it("shows no preview or download button when nothing handles them", () => {
    render(<FileUpload files={[{ id: "f1", name: "a.pdf", status: "clean" }]} />);
    expect(screen.getByText("Clean")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Preview" })).not.toBeInTheDocument();
  });

  it("supports Indonesian runtime messages and fails closed for unknown statuses", () => {
    expect(normalizeQuarantineStatus(undefined)).toBe("pending_scan");
    expect(normalizeQuarantineStatus("approved")).toBe("pending_scan");
    expect(isFileActionAllowed("pending_scan")).toBe(false);
    expect(isFileActionAllowed("clean")).toBe(true);

    render(
      <RuntimeMessagesProvider locale="id">
        <FileUpload files={[{ id: "f1", name: "a.pdf", status: "quarantined" }]} onFileAction={vi.fn()} />
      </RuntimeMessagesProvider>,
    );
    expect(screen.getByText("Dikarantina")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unduh" })).toBeDisabled();
  });
});
