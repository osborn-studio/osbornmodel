import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Field, Group } from "@/components/ui/Field";

describe("ui form primitives", () => {
  it("Field renders label, value, suffix", () => {
    const html = renderToStaticMarkup(<Field label="WACC" value="9" onChange={() => {}} suffix="%" />);
    expect(html).toContain("WACC");
    expect(html).toContain('value="9"');
    expect(html).toContain("%");
  });

  it("Group renders title + children", () => {
    const html = renderToStaticMarkup(<Group title="假设" open><span>x</span></Group>);
    expect(html).toContain("假设");
    expect(html).toContain("x");
  });
});
