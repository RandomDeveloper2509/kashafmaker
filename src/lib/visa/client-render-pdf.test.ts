import { describe, expect, it } from "vitest";
import { classifyPdfPageText } from "./client-render-pdf";

describe("classifyPdfPageText", () => {
  it("flags blank pages with no visual content as unselected", () => {
    const res = classifyPdfPageText("", false);
    expect(res.suggestedSelected).toBe(false);
    expect(res.hint).toBe("Blank page");
  });

  it("keeps scanned image pages with no text layer selected", () => {
    const res = classifyPdfPageText("", true);
    expect(res.suggestedSelected).toBe(true);
  });

  it("flags boilerplate instruction pages without visa fields as unselected", () => {
    const res = classifyPdfPageText(
      "Important Notice & General Rules: Please read these terms and conditions carefully before traveling.",
      true
    );
    expect(res.suggestedSelected).toBe(false);
    expect(res.hint).toContain("Instructions");
  });

  it("keeps visa pages selected even if they also contain a small note/terms line", () => {
    const res = classifyPdfPageText(
      "Name: MOHAMMED ALI Passport No: A12345678 Nationality: Pakistan Terms & Conditions apply",
      true
    );
    expect(res.suggestedSelected).toBe(true);
  });
});
