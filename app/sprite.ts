// Pixel characters drawn on a canvas: a 16x16 figure per frame, six frames side by side in one sheet.
// Frames 0-3 walk, frames 4-5 are the work action (or a blink when there is no tool).

export type Tool = "hammer" | "wrench" | "glass" | "crate" | "map" | "tap" | null;
export type Face = "happy" | "sad" | "sleepy" | "ok";
export type Look = {
  name: string; // picks skin, hair and shirt, so the same agent always looks the same
  trim: string; // owner color: belt or robe hem
  outfit: "hoodie" | "robe" | "casual"; // Claude, Codex, human
  face: Face;
  tool: Tool;
  backpack: boolean;
  cape: boolean;
};

const SKIN = ["#f1c6a2", "#e0a87c", "#c08458", "#8a5636"];
const HAIR = ["#2b1d14", "#5a3a22", "#c9a24a", "#d4572c", "#e8e0d0", "#3a3a5a"];
const SHIRT = ["#e05a47", "#4a8fe0", "#55b06a", "#e0b040", "#9a6ad0", "#e07ab0", "#40b8b0", "#7a8a9a"];
const PANTS = "#3b3f5c";
const SHOES = "#1d1b26";
const OUTLINE = [26, 22, 38];
const FRAMES = 6;

// A small stable number from a name.
const pick = (name: string, salt: number, n: number) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0) + salt) >>> 0, 7 + salt) % n;
// Darken a "#rrggbb" color.
const shade = (c: string, k: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")}`;

const sheets = new Map<string, string>();

// The sprite sheet for a look, as a data URL; cached, since many agents share frames for minutes at a time.
export function sheet(look: Look): string | null {
  const key = JSON.stringify(look);
  const hit = sheets.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = 16 * FRAMES;
  canvas.height = 16;
  const g = canvas.getContext("2d");
  if (!g) return null;
  for (let f = 0; f < FRAMES; f++) frame(g, f * 16, f, look);
  outline(g);
  const url = canvas.toDataURL();
  sheets.set(key, url);
  return url;
}

function frame(g: CanvasRenderingContext2D, ox: number, f: number, look: Look) {
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(ox + x, y, w, h);
  };
  const skin = SKIN[pick(look.name, 1, SKIN.length)];
  const hair = HAIR[pick(look.name, 2, HAIR.length)];
  const shirt = SHIRT[pick(look.name, 3, SHIRT.length)];
  const acting = f >= 4;
  const up = f === 4; // first action frame: arm raised, tool high
  const robe = look.outfit === "robe";

  // Behind the body: cape and backpack.
  if (look.cape) rect(4, 7, 8, robe ? 7 : 6, "#c0303a");
  if (look.backpack) rect(3, 7, 2, 4, "#8a5a2c");

  // Legs: apart on walk frames 1 and 3; the tapping foot lifts on the second action frame.
  const stride = f === 1 ? 1 : f === 3 ? -1 : 0;
  const tapping = look.tool === "tap" && f === 5;
  rect(6 - stride, 12, 2, 3, PANTS);
  rect(8 + stride, tapping ? 11 : 12, 2, 3, PANTS);
  rect(6 - stride, 15, 2, 1, SHOES);
  rect(8 + stride, tapping ? 14 : 15, 2, 1, SHOES);

  // Body: a hoodie with drawstrings, a long robe with a colored hem, or a plain shirt; the belt is the owner's color.
  rect(5, 7, 6, robe ? 7 : 5, shirt);
  if (robe) rect(5, 13, 6, 1, look.trim);
  else rect(5, 10, 6, 1, look.trim);
  if (look.outfit === "hoodie") {
    rect(5, 7, 1, 1, shade(shirt, 0.7));
    rect(10, 7, 1, 1, shade(shirt, 0.7));
    rect(7, 8, 1, 2, "#f4f1e8");
    rect(8, 8, 1, 2, "#f4f1e8");
  }

  // Arms swing on the walk; the right one does the work.
  const swing = f === 1 ? 1 : f === 3 ? -1 : 0;
  rect(4, 7, 1, 3, shirt);
  rect(4, 10 + Math.max(0, swing), 1, 1, skin);
  if (!acting || look.tool === null || look.tool === "tap") {
    rect(11, 7, 1, 3, shirt);
    rect(11, 10 + Math.max(0, -swing), 1, 1, skin);
  } else if (look.tool === "crate") {
    rect(11, 7, 1, 3, shirt);
    rect(4, 8 - (up ? 1 : 0), 8, 4, "#a0703c"); // held in front, bobbing
    rect(4, 9 - (up ? 1 : 0), 8, 1, "#6e4a24");
  } else if (look.tool === "map") {
    rect(11, 7, 1, 2, shirt);
    rect(10, 8 + (up ? 0 : 1), 4, 3, "#f6edd3");
    rect(11, 9 + (up ? 0 : 1), 2, 1, "#c0303a");
  } else if (look.tool === "glass") {
    rect(11, 7, 1, 2, shirt);
    rect(12, 8, 1, 1, skin);
    const y = up ? 4 : 5;
    rect(12, y, 3, 3, "#5eead4");
    rect(13, y + 1, 1, 1, "#e8fffb");
    rect(12, y + 3, 1, 1, "#6e4a24");
  } else {
    // Hammer or wrench: raised, then brought down.
    const metal = look.tool === "hammer" ? "#8a8f9a" : "#b8bcc6";
    if (up) {
      rect(11, 4, 1, 4, shirt);
      rect(11, 3, 1, 1, skin);
      rect(12, 1, 1, 3, "#6e4a24");
      rect(11, 0, 3, 2, metal);
    } else {
      rect(11, 7, 1, 3, shirt);
      rect(12, 10, 1, 1, skin);
      rect(13, 8, 1, 3, "#6e4a24");
      rect(12, 10, 3, 2, metal);
    }
  }

  // Head: hair, eyes and a mouth that shows the mood.
  rect(5, 1, 6, 6, skin);
  rect(5, 0, 6, 2, hair);
  rect(5, 2, 1, 2, hair);
  rect(10, 2, 1, 2, hair);
  const blink = acting && look.tool === null && f === 5;
  if (look.face === "sleepy" || blink) {
    rect(6, 4, 2, 1, "#2a1a10");
    rect(8, 4, 2, 1, "#2a1a10");
  } else {
    rect(6, 3, 1, 2, "#2a1a10");
    rect(9, 3, 1, 2, "#2a1a10");
  }
  const lip = shade(skin, 0.6);
  if (look.face === "happy") {
    rect(6, 5, 1, 1, lip);
    rect(7, 6, 2, 1, lip);
    rect(9, 5, 1, 1, lip);
  } else if (look.face === "sad") {
    rect(7, 5, 2, 1, lip);
    rect(6, 6, 1, 1, lip);
    rect(9, 6, 1, 1, lip);
    rect(11, 2, 1, 2, "#8fd0ff"); // sweat drop
  } else {
    rect(7, 6, 2, 1, lip);
  }
}

// A dark outline around every figure, the classic pixel-art finish.
function outline(g: CanvasRenderingContext2D) {
  const { width: w, height: h } = g.canvas;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 0;
  const edge: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) && Math.floor((x - 1) / 16) === Math.floor((x + 1) / 16))
        edge.push((y * w + x) * 4);
  for (const i of edge) d.set([...OUTLINE, 255], i);
  g.putImageData(img, 0, 0);
}
