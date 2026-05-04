import { encodeCursor, decodeCursor } from "../../src/cursor";

describe("Cursor encoding/decoding", () => {
  it("round-trips a valid payload", () => {
    const payload = { createdAt: "2024-01-15T10:30:00.000Z", id: 42 };
    const cursor = encodeCursor(payload);
    const decoded = decodeCursor(cursor);
    expect(decoded).toEqual(payload);
  });

  it("produces a URL-safe base64 string", () => {
    const cursor = encodeCursor({ createdAt: "2024-01-01T00:00:00.000Z", id: 1 });
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("different payloads produce different cursors", () => {
    const a = encodeCursor({ createdAt: "2024-01-01T00:00:00.000Z", id: 1 });
    const b = encodeCursor({ createdAt: "2024-01-01T00:00:00.000Z", id: 2 });
    expect(a).not.toBe(b);
  });

  it("throws on garbage input", () => {
    expect(() => decodeCursor("not-a-cursor")).toThrow("Invalid cursor");
  });

  it("throws on tampered base64", () => {
    const valid = encodeCursor({ createdAt: "2024-01-01T00:00:00.000Z", id: 1 });
    const tampered = valid.slice(0, -3) + "XXX";
    expect(() => decodeCursor(tampered)).toThrow("Invalid cursor");
  });

  it("throws on empty string", () => {
    expect(() => decodeCursor("")).toThrow("Invalid cursor");
  });
});
