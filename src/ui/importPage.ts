"use client";
// Turn an exported OneNote page (or any page) into a note canvas: pictures go on as pictures, PDF pages are
// rendered to pictures (and their text kept for search/filing), Word files and web/MHT exports become text boxes.
import { emptyCanvas, type Canvas } from "./noteCanvasModel";

const rid = () => Math.random().toString(36).slice(2, 10);
const toJpeg = (cv: HTMLCanvasElement) => cv.toDataURL("image/jpeg", 0.82);
async function imageFile(f: Blob, max = 1600) {
  const img = await createImageBitmap(f); const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k; c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return { src: toJpeg(c), w: c.width, h: c.height };
}
const htmlText = (html: string) => { const d = new DOMParser().parseFromString(html, "text/html"); d.querySelectorAll("script,style").forEach((x) => x.remove()); d.querySelectorAll("br").forEach((b) => b.replaceWith("\n")); d.querySelectorAll("p,div,li,h1,h2,h3,h4,tr").forEach((b) => b.append("\n")); return (d.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim(); };
const qp = (s: string) => s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

export async function importFiles(files: File[]): Promise<{ title: string; canvas: Canvas; body: string }> {
  const c = emptyCanvas(); let y = 40; const texts: string[] = [];
  const addImg = (im: { src: string; w: number; h: number }) => { const w = Math.min(1000, im.w), h = Math.round((im.h / im.w) * w); c.elements.push({ id: rid(), type: "image", x: 40, y, w, h, src: im.src }); y += h + 24; };
  const addText = (t: string) => { if (!t.trim()) return; texts.push(t); c.elements.push({ id: rid(), type: "text", x: 40, y, w: 1000, content: t }); y += Math.max(64, t.split("\n").length * 32) + 24; };
  for (const f of files) {
    const n = f.name.toLowerCase();
    if (f.type.startsWith("image/")) addImg(await imageFile(f));
    else if (n.endsWith(".pdf")) {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const doc = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
        const pg = await doc.getPage(i); const vp = pg.getViewport({ scale: 1.6 });
        const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
        await pg.render({ canvasContext: cv.getContext("2d")!, viewport: vp }).promise;
        addImg({ src: toJpeg(cv), w: cv.width, h: cv.height });
        const tc = await pg.getTextContent(); texts.push(tc.items.map((x) => ("str" in x ? x.str : "")).join(" "));
      }
    } else if (n.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const r = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
      const d = new DOMParser().parseFromString(r.value, "text/html");
      for (const im of [...d.querySelectorAll("img")]) { const src = im.getAttribute("src") ?? ""; if (src.startsWith("data:")) addImg(await imageFile(await (await fetch(src)).blob())); im.remove(); }
      addText(htmlText(d.body.innerHTML));
    } else if (n.endsWith(".mht") || n.endsWith(".mhtml")) {
      const raw = await f.text();
      const parts = raw.split(/\r?\n--[^\r\n]+/);
      for (const p of parts) {
        const head = p.slice(0, 600).toLowerCase(), body = p.replace(/^[\s\S]*?\r?\n\r?\n/, "");
        if (head.includes("content-type: text/html")) addText(htmlText(head.includes("quoted-printable") ? qp(body) : body));
        else if (head.includes("content-type: image/") && head.includes("base64")) { try { const mime = head.match(/content-type: (image\/[a-z+]+)/)?.[1] ?? "image/png"; addImg(await imageFile(await (await fetch(`data:${mime};base64,${body.replace(/\s/g, "")}`)).blob())); } catch { /* skip a broken picture */ } }
      }
    } else if (n.endsWith(".html") || n.endsWith(".htm")) addText(htmlText(await f.text()));
    else addText(await f.text());
  }
  c.height = Math.max(1500, Math.ceil((y + 400) / 100) * 100);
  return { title: files[0]?.name.replace(/\.[^.]+$/, "") ?? "Imported page", canvas: c, body: texts.join("\n\n").slice(0, 60000) };
}

/** Photos and PDFs → JPEG data URLs (PDF pages rendered), for marking with a mark scheme attached. */
export async function filesToImages(files: File[], maxPages = 6): Promise<string[]> {
  const out: string[] = [];
  for (const f of files) {
    if (f.type.startsWith("image/")) out.push((await imageFile(f)).src);
    else if (f.name.toLowerCase().endsWith(".pdf")) {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const doc = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) { const pg = await doc.getPage(i); const vp = pg.getViewport({ scale: 1.4 }); const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext("2d")!, viewport: vp }).promise; out.push(toJpeg(cv)); }
    }
  }
  return out;
}
