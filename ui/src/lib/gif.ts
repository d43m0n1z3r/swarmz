/* Zero-dependency GIF89a encoder (exact palette <= 255, 5-bit median cut > 255, delta crop + LZW) */

export interface GifFrame {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  delayCs: number;
}

export interface GifEncodeOptions {
  width: number;
  height: number;
  loop?: number;
  maxColors?: number;
}

function writeU16LE(out: number[], val: number): void {
  out.push(val & 0xff, (val >> 8) & 0xff);
}

function writeSubBlocks(out: number[], data: number[]): void {
  let offset = 0;
  while (offset < data.length) {
    const size = Math.min(255, data.length - offset);
    out.push(size);
    for (let i = 0; i < size; i++) {
      out.push(data[offset + i]!);
    }
    offset += size;
  }
  out.push(0x00);
}

function buildMedianCutPalette(rgba: Uint8ClampedArray, maxColors: number): number[][] {
  const counts = new Map<number, number>();
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i]! >> 3;
    const g = rgba[i + 1]! >> 3;
    const b = rgba[i + 2]! >> 3;
    const key = (r << 10) | (g << 5) | b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  interface Bucket {
    keys: Array<{ key: number; r: number; g: number; b: number; count: number }>;
  }

  const initial: Bucket = { keys: [] };
  for (const [key, count] of counts.entries()) {
    initial.keys.push({
      key,
      r: ((key >> 10) & 31) << 3,
      g: ((key >> 5) & 31) << 3,
      b: (key & 31) << 3,
      count,
    });
  }

  const buckets: Bucket[] = [initial];
  while (buckets.length < maxColors) {
    let splitIdx = -1;
    let bestRange = -1;
    let splitChannel: 'r' | 'g' | 'b' = 'r';

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i]!;
      if (b.keys.length <= 1) continue;
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
      for (const item of b.keys) {
        if (item.r < minR) minR = item.r;
        if (item.r > maxR) maxR = item.r;
        if (item.g < minG) minG = item.g;
        if (item.g > maxG) maxG = item.g;
        if (item.b < minB) minB = item.b;
        if (item.b > maxB) maxB = item.b;
      }
      const rRange = maxR - minR;
      const gRange = maxG - minG;
      const bRange = maxB - minB;
      const m = Math.max(rRange, gRange, bRange);
      if (m > bestRange) {
        bestRange = m;
        splitIdx = i;
        splitChannel = m === rRange ? 'r' : m === gRange ? 'g' : 'b';
      }
    }

    if (splitIdx === -1) break;
    const target = buckets.splice(splitIdx, 1)[0]!;
    target.keys.sort((a, b) => a[splitChannel] - b[splitChannel]);
    const mid = Math.max(1, Math.floor(target.keys.length / 2));
    buckets.push({ keys: target.keys.slice(0, mid) });
    buckets.push({ keys: target.keys.slice(mid) });
  }

  const palette: number[][] = [];
  for (const b of buckets) {
    let total = 0, sr = 0, sg = 0, sb = 0;
    for (const item of b.keys) {
      total += item.count;
      sr += item.r * item.count;
      sg += item.g * item.count;
      sb += item.b * item.count;
    }
    if (total > 0) {
      palette.push([Math.round(sr / total), Math.round(sg / total), Math.round(sb / total)]);
    }
  }
  return palette;
}

function buildPalette(frames: GifFrame[], maxColors: number): { palette: number[][]; lookup: Map<number, number> } {
  const unique = new Map<number, number>();
  let exact = true;
  for (const frame of frames) {
    const rgba = frame.rgba;
    for (let i = 0; i < rgba.length; i += 4) {
      const rgb = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
      if (!unique.has(rgb)) {
        if (unique.size >= maxColors) {
          exact = false;
          break;
        }
        unique.set(rgb, unique.size);
      }
    }
    if (!exact) break;
  }

  if (exact) {
    const palette: number[][] = [];
    for (const rgb of unique.keys()) {
      palette.push([(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff]);
    }
    return { palette, lookup: unique };
  }

  // Fallback: 5-bit median-cut across first frame (and sample of others)
  const palette = buildMedianCutPalette(frames[0]!.rgba, maxColors);
  return { palette, lookup: new Map() };
}

function nearestColorIndex(palette: number[][], r: number, g: number, b: number, cache: Map<number, number>): number {
  const key = (r << 16) | (g << 8) | b;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const c = palette[i]!;
    const dr = r - c[0]!;
    const dg = g - c[1]!;
    const db = b - c[2]!;
    const d = dr * dr + dg * dg + db * db;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      if (d === 0) break;
    }
  }
  cache.set(key, bestIdx);
  return bestIdx;
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const maxTable = 4096;

  let dict = new Map<number, number>();
  const resetDict = () => {
    dict = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);
  if (indices.length === 0) {
    emit(eoiCode);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return bytes;
  }

  let prefix = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = (prefix << 12) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < maxTable) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize += 1;
        }
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);
  return bytes;
}

export function encodeGif89a(frames: GifFrame[], options: GifEncodeOptions): Uint8Array {
  if (frames.length === 0) {
    throw new Error('encodeGif89a requires at least 1 frame');
  }
  const width = Math.max(1, Math.floor(options.width));
  const height = Math.max(1, Math.floor(options.height));
  const loop = options.loop ?? 0;
  const maxColors = Math.min(255, Math.max(2, options.maxColors ?? 255));

  const { palette: rawPalette, lookup } = buildPalette(frames, maxColors);
  const transparentIndex = rawPalette.length; // Reserve last slot for delta transparency
  const totalSlotsNeeded = Math.max(2, transparentIndex + 1);
  let tableBits = 1;
  while ((1 << tableBits) < totalSlotsNeeded && tableBits < 8) tableBits += 1;
  const tableSize = 1 << tableBits;
  const minCodeSize = Math.max(2, tableBits);

  const out: number[] = [];
  // Header: GIF89a
  out.push(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
  // Logical Screen Descriptor
  writeU16LE(out, width);
  writeU16LE(out, height);
  out.push(0x80 | 0x70 | (tableBits - 1)); // Global Color Table flag + 8-bit color res + size
  out.push(0x00); // Background index
  out.push(0x00); // Pixel aspect ratio

  // Global Color Table
  for (let i = 0; i < tableSize; i++) {
    const c = rawPalette[i];
    if (c) out.push(c[0]!, c[1]!, c[2]!);
    else out.push(0, 0, 0);
  }

  // NETSCAPE 2.0 looping extension
  out.push(0x21, 0xff, 0x0b);
  const netscape = 'NETSCAPE2.0';
  for (let i = 0; i < netscape.length; i++) out.push(netscape.charCodeAt(i));
  out.push(0x03, 0x01);
  writeU16LE(out, loop);
  out.push(0x00);

  let prevIndexed: Uint8Array | null = null;
  const colorCache = new Map<number, number>(lookup);

  for (let f = 0; f < frames.length; f++) {
    const frame = frames[f]!;
    const rgba = frame.rgba;
    const indexed = new Uint8Array(width * height);
    for (let p = 0; p < width * height; p++) {
      const i = p * 4;
      indexed[p] = nearestColorIndex(rawPalette, rgba[i]!, rgba[i + 1]!, rgba[i + 2]!, colorCache);
    }

    // Delta bounding-box crop
    let left = 0, top = 0, right = width - 1, bottom = height - 1;
    let useTransparent = false;
    if (prevIndexed) {
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (indexed[idx] !== prevIndexed[idx]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX === -1) {
        // Identical frame: emit 1x1 transparent pixel
        left = 0;
        top = 0;
        right = 0;
        bottom = 0;
        useTransparent = true;
      } else {
        left = minX;
        top = minY;
        right = maxX;
        bottom = maxY;
        useTransparent = transparentIndex < tableSize;
      }
    }

    const subW = right - left + 1;
    const subH = bottom - top + 1;
    const subIndices = new Uint8Array(subW * subH);
    for (let y = 0; y < subH; y++) {
      for (let x = 0; x < subW; x++) {
        const fullIdx = (top + y) * width + (left + x);
        if (prevIndexed && useTransparent && indexed[fullIdx] === prevIndexed[fullIdx]) {
          subIndices[y * subW + x] = transparentIndex;
        } else {
          subIndices[y * subW + x] = indexed[fullIdx]!;
        }
      }
    }

    // Graphic Control Extension (disposal method 1 = do not dispose)
    const delayCs = Math.max(2, Math.round(frame.delayCs));
    out.push(0x21, 0xf9, 0x04);
    out.push((1 << 2) | (useTransparent ? 1 : 0));
    writeU16LE(out, delayCs);
    out.push(useTransparent ? transparentIndex : 0);
    out.push(0x00);

    // Image Descriptor
    out.push(0x2c);
    writeU16LE(out, left);
    writeU16LE(out, top);
    writeU16LE(out, subW);
    writeU16LE(out, subH);
    out.push(0x00);

    // LZW Image Data
    out.push(minCodeSize);
    const compressed = lzwEncode(subIndices, minCodeSize);
    writeSubBlocks(out, compressed);

    prevIndexed = indexed;
  }

  // GIF trailer
  out.push(0x3b);
  return new Uint8Array(out);
}

export function triggerGifDownload(
  bytes: Uint8Array,
  filename: string,
  onFallbackPreview?: (dataUrl: string, filename: string) => void,
): void {
  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], { type: 'image/gif' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch {
    if (onFallbackPreview) {
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
      onFallbackPreview(`data:image/gif;base64,${btoa(binary)}`, filename);
    }
  }
}
