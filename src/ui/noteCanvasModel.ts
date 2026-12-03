// Shared (server and client) helpers for note pages: no React here, so tools can use them.
export type Stroke = { c: string; w: number; hl?: boolean; op?: number; pts: [number, number][] };
export type El = { id: string; type: "text" | "image"; x: number; y: number; w: number; h?: number; content?: string; src?: string; fs?: number; bg?: string; locked?: boolean };
export type Canvas = { elements: El[]; strokes: Stroke[]; height: number; paper?: "plain" | "lined" | "grid" | "dots"; pageColor?: string };
const rid = () => Math.random().toString(36).slice(2, 10);
export const emptyCanvas = (body?: string): Canvas => ({ elements: body?.trim() ? [{ id: rid(), type: "text", x: 40, y: 40, w: 980, content: body }] : [], strokes: [], height: 1500, paper: "lined" });
/** The page's typed text (for search, flashcards and filing). */
export const canvasText = (c: Canvas) => c.elements.filter((e) => e.type === "text" && e.content?.trim()).sort((a, b) => a.y - b.y || a.x - b.x).map((e) => e.content!.trim()).join("\n\n");
