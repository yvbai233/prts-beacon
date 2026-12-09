// Pure-JS standard BLAKE3-256 implementation for Cloudflare Workers Static Assets hashing.

const IV = Uint32Array.of(
  0x6a09e667,
  0xbb67ae85,
  0x3c6ef372,
  0xa54ff53a,
  0x510e527f,
  0x9b05688c,
  0x1f83d9ab,
  0x5be0cd19
);

const MSG_PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];

const BLOCK_LEN = 64;
const CHUNK_LEN = 1024;
const OUT_LEN = 32;

const CHUNK_START = 1 << 0;
const CHUNK_END = 1 << 1;
const PARENT = 1 << 2;
const ROOT = 1 << 3;

const utf8Encoder = new TextEncoder();

function rotr32(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function g(state, a, b, c, d, mx, my) {
  state[a] = (state[a] + state[b] + mx) | 0;
  state[d] = rotr32(state[d] ^ state[a], 16);
  state[c] = (state[c] + state[d]) | 0;
  state[b] = rotr32(state[b] ^ state[c], 12);
  state[a] = (state[a] + state[b] + my) | 0;
  state[d] = rotr32(state[d] ^ state[a], 8);
  state[c] = (state[c] + state[d]) | 0;
  state[b] = rotr32(state[b] ^ state[c], 7);
}

function round(state, m) {
  g(state, 0, 4, 8, 12, m[0], m[1]);
  g(state, 1, 5, 9, 13, m[2], m[3]);
  g(state, 2, 6, 10, 14, m[4], m[5]);
  g(state, 3, 7, 11, 15, m[6], m[7]);
  g(state, 0, 5, 10, 15, m[8], m[9]);
  g(state, 1, 6, 11, 12, m[10], m[11]);
  g(state, 2, 7, 8, 13, m[12], m[13]);
  g(state, 3, 4, 9, 14, m[14], m[15]);
}

function permute(m, next) {
  for (let i = 0; i < 16; i++) {
    next[i] = m[MSG_PERMUTATION[i]];
  }
  m.set(next);
}

function wordsFromLittleEndianBytes(bytes, offset, len, outWords) {
  outWords.fill(0);
  const fullWords = len >>> 2;
  for (let i = 0; i < fullWords; i++) {
    const p = offset + (i << 2);
    outWords[i] =
      bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24);
  }
  const rem = len & 3;
  if (rem > 0) {
    const base = offset + (fullWords << 2);
    let word = 0;
    for (let i = 0; i < rem; i++) {
      word |= bytes[base + i] << (i * 8);
    }
    outWords[fullWords] = word >>> 0;
  }
}

function compress(chainingValue, blockWords, counter, blockLen, flags) {
  const counterLow = counter >>> 0;
  const counterHigh = Math.floor(counter / 0x100000000) >>> 0;

  const state = Uint32Array.of(
    chainingValue[0],
    chainingValue[1],
    chainingValue[2],
    chainingValue[3],
    chainingValue[4],
    chainingValue[5],
    chainingValue[6],
    chainingValue[7],
    IV[0],
    IV[1],
    IV[2],
    IV[3],
    counterLow,
    counterHigh,
    blockLen >>> 0,
    flags >>> 0
  );

  const m = Uint32Array.from(blockWords);
  const scratch = new Uint32Array(16);

  for (let r = 0; r < 7; r++) {
    round(state, m);
    if (r < 6) {
      permute(m, scratch);
    }
  }

  for (let i = 0; i < 8; i++) {
    state[i] ^= state[i + 8];
    state[i + 8] ^= chainingValue[i];
  }
  return state;
}

function makeOutput(inputCv, blockWords, counter, blockLen, flags) {
  return {
    chainingValue() {
      return compress(inputCv, blockWords, counter, blockLen, flags).slice(0, 8);
    },
    rootOutputBytes(outLen = OUT_LEN) {
      const out = new Uint8Array(outLen);
      let outputBlockCounter = 0;
      for (let off = 0; off < outLen; off += 2 * OUT_LEN) {
        const words = compress(
          inputCv,
          blockWords,
          outputBlockCounter,
          blockLen,
          flags | ROOT
        );
        const wordsNeeded = Math.min(16, Math.ceil((outLen - off) / 4));
        for (let i = 0; i < wordsNeeded; i++) {
          const w = words[i];
          const base = off + i * 4;
          if (base < outLen) out[base] = w & 0xff;
          if (base + 1 < outLen) out[base + 1] = (w >>> 8) & 0xff;
          if (base + 2 < outLen) out[base + 2] = (w >>> 16) & 0xff;
          if (base + 3 < outLen) out[base + 3] = (w >>> 24) & 0xff;
        }
        outputBlockCounter++;
      }
      return out;
    },
  };
}

function parentOutput(leftCv, rightCv, keyWords, flags) {
  const blockWords = new Uint32Array(16);
  blockWords.set(leftCv, 0);
  blockWords.set(rightCv, 8);
  return makeOutput(keyWords, blockWords, 0, BLOCK_LEN, flags | PARENT);
}

class ChunkState {
  constructor(keyWords, chunkCounter, flags) {
    this.chainingValue = Uint32Array.from(keyWords);
    this.chunkCounter = chunkCounter;
    this.block = new Uint8Array(BLOCK_LEN);
    this.blockLen = 0;
    this.blocksCompressed = 0;
    this.flags = flags;
  }

  len() {
    return BLOCK_LEN * this.blocksCompressed + this.blockLen;
  }

  startFlag() {
    return this.blocksCompressed === 0 ? CHUNK_START : 0;
  }

  update(input, offset, end) {
    const blockWords = new Uint32Array(16);
    while (offset < end) {
      if (this.blockLen === BLOCK_LEN) {
        wordsFromLittleEndianBytes(this.block, 0, BLOCK_LEN, blockWords);
        this.chainingValue = compress(
          this.chainingValue,
          blockWords,
          this.chunkCounter,
          BLOCK_LEN,
          this.flags | this.startFlag()
        ).slice(0, 8);
        this.blocksCompressed++;
        this.block.fill(0);
        this.blockLen = 0;
      }

      const want = BLOCK_LEN - this.blockLen;
      const take = Math.min(want, end - offset);
      this.block.set(input.subarray(offset, offset + take), this.blockLen);
      this.blockLen += take;
      offset += take;
    }
  }

  output() {
    const blockWords = new Uint32Array(16);
    wordsFromLittleEndianBytes(this.block, 0, this.blockLen, blockWords);
    return makeOutput(
      this.chainingValue,
      blockWords,
      this.chunkCounter,
      this.blockLen,
      this.flags | this.startFlag() | CHUNK_END
    );
  }
}

export function blake3(input) {
  const bytes = typeof input === "string" ? utf8Encoder.encode(input) : input;
  const keyWords = IV;
  const flags = 0;
  const cvStack = [];
  let chunkState = new ChunkState(keyWords, 0, flags);
  let pos = 0;

  while (pos < bytes.length) {
    if (chunkState.len() === CHUNK_LEN) {
      let chunkCv = chunkState.output().chainingValue();
      let totalChunks = chunkState.chunkCounter + 1;
      while (totalChunks % 2 === 0) {
        chunkCv = parentOutput(cvStack.pop(), chunkCv, keyWords, flags).chainingValue();
        totalChunks = Math.floor(totalChunks / 2);
      }
      cvStack.push(chunkCv);
      chunkState = new ChunkState(keyWords, chunkState.chunkCounter + 1, flags);
    }

    const want = CHUNK_LEN - chunkState.len();
    const take = Math.min(want, bytes.length - pos);
    chunkState.update(bytes, pos, pos + take);
    pos += take;
  }

  let output = chunkState.output();
  while (cvStack.length > 0) {
    output = parentOutput(cvStack.pop(), output.chainingValue(), keyWords, flags);
  }
  return output.rootOutputBytes(OUT_LEN);
}

export function blake3Hex(input) {
  const digest = blake3(input);
  let hex = "";
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Compute the 32-char hex asset key used by Cloudflare Workers Static Assets
 * (`blake3(base64(fileBytes) + extWithoutDot).slice(0, 32)`).
 */
export function cloudflareAssetHash(bytes, extWithoutDot) {
  const b64 = Buffer.from(bytes).toString("base64");
  return blake3Hex(b64 + extWithoutDot).slice(0, 32);
}
