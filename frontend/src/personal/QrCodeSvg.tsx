import React, { useMemo } from 'react';

/**
 * Pure zero-dependency QR Code SVG renderer (ISO/IEC 18004 Byte mode, ECC Level L, Versions 1–6).
 * Renders crisp scannable vector QR codes for session join URLs/codes with theme semantic tokens.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

// Single-block ECC-L specs for Versions 1..6 (max bytes: 17, 32, 53, 78, 106, 134)
const VER_SPECS: Array<{ ver: number; size: number; dataCw: number; ecCw: number; align: number[] }> = [
  { ver: 1, size: 21, dataCw: 19, ecCw: 7, align: [] },
  { ver: 2, size: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
  { ver: 3, size: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
  { ver: 4, size: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
  { ver: 5, size: 37, dataCw: 108, ecCw: 26, align: [6, 30] },
  { ver: 6, size: 41, dataCw: 136, ecCw: 36, align: [6, 34] },
];

function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = VER_SPECS.find((s) => bytes.length + 2 <= s.dataCw) || VER_SPECS[VER_SPECS.length - 1];
  const payload = bytes.slice(0, spec.dataCw - 2);

  // Bit buffer: mode 0100 (byte), 8-bit length, payload, terminator, padding
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  pushBits(0, Math.min(4, spec.dataCw * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(spec.dataCw);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataCw[i] = v;
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  for (let i = bits.length / 8; i < spec.dataCw; i++) {
    dataCw[i] = pads[pi++ % 2];
  }

  const ecCw = rsEncode(dataCw, spec.ecCw);
  const allBits: number[] = [];
  for (const b of dataCw) for (let i = 7; i >= 0; i--) allBits.push((b >>> i) & 1);
  for (const b of ecCw) for (let i = 7; i >= 0; i--) allBits.push((b >>> i) & 1);

  const n = spec.size;
  const mat: Array<Array<boolean | null>> = Array.from({ length: n }, () => Array(n).fill(null));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false));

  const setModule = (r: number, c: number, val: boolean, lock = true) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    mat[r][c] = val;
    if (lock) reserved[r][c] = true;
  };

  const placeFinder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inside &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setModule(tr + r, tc + c, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) === 2 || (dr === 0 && dc === 0);
          setModule(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = n - 8; i < n; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  setModule(n - 8, 8, true);

  // Place data bits in zigzag
  let bi = 0;
  let upward = true;
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const cc = c - dc;
        if (reserved[r][cc]) continue;
        const raw = bi < allBits.length ? allBits[bi++] === 1 : false;
        // Apply Mask 0: (r + c) % 2 === 0
        mat[r][cc] = (r + cc) % 2 === 0 ? !raw : raw;
      }
    }
    upward = !upward;
  }

  // Format info for ECC-L (01) + Mask 0 (000) -> BCH + XOR 0x5412 = 0x77c4
  const fmt = 0x77c4;
  for (let i = 0; i < 15; i++) {
    const bit = ((fmt >>> i) & 1) === 1;
    // Around top-left
    if (i < 6) mat[8][i] = bit;
    else if (i < 8) mat[8][i + 1] = bit;
    else mat[14 - i][8] = bit;
    // Split copy
    if (i < 8) mat[n - 1 - i][8] = bit;
    else mat[8][n - 15 + i] = bit;
  }
  mat[n - 8][8] = true;

  return mat.map((row) => row.map((v) => Boolean(v)));
}

export const QrCodeSvg: React.FC<{ value: string; size?: number; label?: string }> = ({
  value,
  size = 180,
  label = 'Mã QR tham gia buổi học',
}) => {
  const matrix = useMemo(() => encodeQrMatrix(value || 'LMSPLUS'), [value]);
  const quiet = 2;
  const total = matrix.length + quiet * 2;
  const paths: string[] = [];
  for (let r = 0; r < matrix.length; r++) {
    for (let c = 0; c < matrix.length; c++) {
      if (matrix[r][c]) paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      style={{
        display: 'block',
        background: 'var(--bg-surface)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <path d={paths.join('')} fill="var(--text-primary)" />
    </svg>
  );
};
