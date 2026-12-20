import { expect, test } from "vitest";
function luminance(hex: string) {
  const rgb = hex
    .match(/\w\w/g)!
    .map((value) => parseInt(value, 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
test("text, muted labels, placeholders, Docker states, toasts and editor tokens meet 4.5:1 on their surfaces", () => {
  for (const [text, background] of [
    ["bcbec4", "181a1c"],
    ["bcbec4", "252729"],
    ["989ca6", "181a1c"],
    ["989ca6", "202224"],
    ["989ca6", "252729"],
    ["b0b4be", "303338"],
    ["9296a0", "202224"],
    ["cad7f3", "293e65"],
    ["e0e9ff", "315386"],
    ["b5e0be", "233829"],
    ["f2cf94", "3d311f"],
    ["f4b4b4", "422427"],
    ["c5cbe0", "2d3240"],
    ["e1e4ee", "20232b"],
    ["f7d6d8", "2b1d20"],
    ["d6b6ba", "2b1d20"],
    ["d6f0dc", "1c2821"],
    ["e0e9ff", "1d2536"],
    ["A6C69B", "181a1c"],
    ["E5B695", "181a1c"],
    ["B6C5FF", "181a1c"],
  ]) {
    const a = luminance(text),
      b = luminance(background);
    expect(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    ).toBeGreaterThanOrEqual(4.5);
  }
});
