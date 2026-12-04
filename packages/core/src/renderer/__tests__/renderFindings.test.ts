import { describe, expect, it } from "vitest";
import { RenderFindings, type DocumentErrorReport } from "../documentErrors";
import { ERROR_CODES } from "../../errors/errors";

const unknownNode: DocumentErrorReport = {
  code: ERROR_CODES.UNSUPPORTED_COMPONENT,
  message: "Unknown node type: NoSuchWidget",
  source: "render",
  fatal: false,
  nodeId: "unknown",
};

describe("RenderFindings.flush", () => {
  it("tells the handler of the pass that began last what was noted, once", () => {
    const findings = new RenderFindings();
    const told: DocumentErrorReport[] = [];
    findings.begin("doc", (report) => told.push(report));

    findings.note(unknownNode);
    findings.flush();
    findings.flush();

    expect(told).toEqual([unknownNode]);
  });

  it("tells what a node noted when it rendered without its document, before the next pass drops it", () => {
    const findings = new RenderFindings();
    const told: DocumentErrorReport[] = [];
    const onError = (report: DocumentErrorReport) => told.push(report);
    findings.begin("doc", onError);
    findings.tell(onError);

    // A node renders on its own, notes what it cannot render, and commits.
    findings.note(unknownNode);
    findings.flush();
    // The next pass of the document does not render that node again.
    findings.begin("doc", onError);
    findings.tell(onError);

    expect(told).toEqual([unknownNode]);
  });

  it("tells nothing when nothing was noted", () => {
    const findings = new RenderFindings();
    const told: DocumentErrorReport[] = [];
    findings.begin("doc", (report) => told.push(report));

    findings.flush();

    expect(told).toEqual([]);
  });
});
