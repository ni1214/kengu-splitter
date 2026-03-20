'use strict';
const { createCanvas } = require('@napi-rs/canvas');
const fs   = require('fs');
const path = require('path');

async function drawIcon(size) {
  const canvas = createCanvas(size, size);
  const ctx    = canvas.getContext('2d');
  const s      = size;

  // ── 背景（角丸、ネイビー） ──────────────────────────────
  const r = s * 0.18;
  ctx.fillStyle = '#002045';
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(s - r, 0);
  ctx.quadraticCurveTo(s, 0, s, r);
  ctx.lineTo(s, s - r);
  ctx.quadraticCurveTo(s, s, s - r, s);
  ctx.lineTo(r, s);
  ctx.quadraticCurveTo(0, s, 0, s - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  // ── ドア外枠 ────────────────────────────────────────────
  const lw   = Math.max(1, s * 0.055);
  const dW   = s * 0.48;
  const dH   = s * 0.58;
  const dX   = (s - dW) / 2;
  const dY   = s * 0.19;

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth   = lw;
  ctx.lineJoin    = 'round';
  ctx.strokeRect(dX, dY, dW, dH);

  // ── ドア内パネル（上下２分割の線） ─────────────────────
  const midY = dY + dH * 0.46;
  ctx.beginPath();
  ctx.moveTo(dX + lw, midY);
  ctx.lineTo(dX + dW - lw, midY);
  ctx.stroke();

  // ── ドアノブ ─────────────────────────────────────────────
  const knobR = Math.max(1.5, s * 0.042);
  const knobX = dX + dW * 0.74;
  const knobY = dY + dH * 0.63;

  ctx.fillStyle = 'rgba(173,199,247,0.95)'; // accent blue
  ctx.beginPath();
  ctx.arc(knobX, knobY, knobR, 0, Math.PI * 2);
  ctx.fill();

  // ── 床ライン ─────────────────────────────────────────────
  const floorY = dY + dH + lw * 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth   = Math.max(1, lw * 0.6);
  ctx.beginPath();
  ctx.moveTo(dX - s * 0.06, floorY);
  ctx.lineTo(dX + dW + s * 0.06, floorY);
  ctx.stroke();

  return canvas.encode('png');
}

async function main() {
  const outDir = path.join(__dirname, '..', 'renderer');
  fs.mkdirSync(outDir, { recursive: true });

  // 256px PNG（ウィンドウアイコン用）
  const png256 = await drawIcon(256);
  fs.writeFileSync(path.join(outDir, 'icon.png'), png256);

  // ICO ファイル生成（複数サイズを PNG として埋め込む）
  const sizes = [16, 32, 48, 64, 128, 256];
  const pngs  = await Promise.all(sizes.map(drawIcon));

  const HEADER_SIZE = 6;
  const DIR_SIZE    = 16;
  let offset        = HEADER_SIZE + DIR_SIZE * sizes.length;

  const header = Buffer.alloc(HEADER_SIZE);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(sizes.length, 4);

  const dirs = sizes.map((sz, i) => {
    const d = Buffer.alloc(DIR_SIZE);
    d.writeUInt8(sz >= 256 ? 0 : sz, 0); // width  (0 = 256)
    d.writeUInt8(sz >= 256 ? 0 : sz, 1); // height (0 = 256)
    d.writeUInt8(0,  2); // color count
    d.writeUInt8(0,  3); // reserved
    d.writeUInt16LE(1,  4); // planes
    d.writeUInt16LE(32, 6); // bit count
    d.writeUInt32LE(pngs[i].length, 8);
    d.writeUInt32LE(offset, 12);
    offset += pngs[i].length;
    return d;
  });

  const ico = Buffer.concat([header, ...dirs, ...pngs]);
  fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);

  console.log('✅ icon.png / icon.ico を作成しました');
}

main().catch(e => { console.error(e); process.exit(1); });
