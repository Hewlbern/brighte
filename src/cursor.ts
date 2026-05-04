export interface CursorPayload {
  createdAt: string;
  id: number;
}

const PREFIX = "cursor:";

export function encodeCursor(payload: CursorPayload): string {
  const json = JSON.stringify({ c: payload.createdAt, i: payload.id });
  return Buffer.from(PREFIX + json).toString("base64url");
}

export function decodeCursor(cursor: string): CursorPayload {
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf-8");
    if (!raw.startsWith(PREFIX)) throw new Error("invalid prefix");
    const parsed = JSON.parse(raw.slice(PREFIX.length));
    if (typeof parsed.c !== "string" || typeof parsed.i !== "number") {
      throw new Error("invalid shape");
    }
    return { createdAt: parsed.c, id: parsed.i };
  } catch {
    throw new Error("Invalid cursor");
  }
}
