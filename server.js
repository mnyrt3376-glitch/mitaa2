// ميتاء – سيرفر مصحح لـ Vercel
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KEY = process.env.GEMINI_API_KEY;
const TEXT_MODEL = process.env.TEXT_MODEL || "gemini-2.5-flash";
const IMAGE_MODEL = process.env.IMAGE_MODEL || "gemini-2.5-flash-image";
const dir = path.dirname(fileURLToPath(import.meta.url));

async function gemini(model, body) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || "خطأ من Google");
  return j;
}
const split = (u) => {
  const m = /^data:(.+?);base64,(.*)$/.exec(u || "");
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
};
async function chat({ messages, image }) {
  const contents = messages.map((m, i) => {
    const parts = [{ text: m.content }];
    const img = i === messages.length - 1 ? split(image) : null;
    if (img) parts.push({ inlineData: img });
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
  const j = await gemini(TEXT_MODEL, { contents });
  const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!text) throw new Error("قوقل ما رجع رد - جرب مرة ثانية");
  return { text };
}
async function edit({ image, prompt }) {
  const img = split(image);
  if (!img) throw new Error("الصورة غير صالحة");
  const instruction = `Edit this photo according to the request (Arabic): ${prompt}\nKeep the person's face, identity and pose unchanged unless asked. Make it photorealistic. Do NOT add any text, letters or watermarks.`;
  const j = await gemini(IMAGE_MODEL, {
    contents: [{ role: "user", parts: [{ text: instruction }, { inlineData: img }] }],
  });
  const part = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
  const d = part && part.inlineData;
  if (!d) throw new Error("الموديل ما رجّع صورة (ممكن رفض الطلب)");
  return { image: `data:${d.mimeType};base64,${d.data}` };
}
const routes = { "/api/chat": chat, "/api/edit": edit };
const server = http.createServer(async (req, res) => {
  const send = (code, obj, type = "application/json") => { res.writeHead(code, { "Content-Type": type }); res.end(type === "application/json" ? JSON.stringify(obj) : obj); };
  if (!KEY) return send(500, { error: "GEMINI_API_KEY مو موجود في Vercel" });
  const url = req.url.split("?")[0];
  if (req.method === "POST" && routes[url]) {
    let raw = "";
    for await (const c of req) { raw += c; if (raw.length > 15e6) return send(413, { error: "الصورة كبيرة" }); }
    try { send(200, await routes[url](JSON.parse(raw))); }
    catch (e) { send(500, { error: e.message }); }
  } else if (req.method === "GET" && (url === "/" || url === "/index.html")) {
    send(200, fs.readFileSync(path.join(dir, "index.html")), "text/html; charset=utf-8");
  } else send(404, { error: "not found" });
});

// هذا هو التصحيح: بدون listen، Vercel هو اللي يشغله
export default function handler(req, res) {
  server.emit('request', req, res);
}
