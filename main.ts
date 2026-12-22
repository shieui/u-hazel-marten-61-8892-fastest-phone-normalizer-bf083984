// Fastest Phone Normalizer — one pass over the bytes.
//
// Same seven steps as the string version, but no line is ever turned
// into a string: digits are collected into a fixed 64-byte array while
// scanning, the extension tail is checked in place, calling codes are
// looked up in flat typed arrays (lengths as a bitmask, trunk flag in
// bit 12), and answers are written straight into one output buffer.

import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

// [calling code, trunk 0?, national-length bitmask (bit n = length n)]
const DATA = [
  1, 0, 1024, 20, 1, 1792, 27, 1, 512, 30, 0, 1024, 31, 1, 512,
  32, 1, 768, 33, 1, 512, 34, 0, 512, 39, 0, 4032, 40, 1, 512,
  41, 1, 512, 44, 1, 1536, 45, 0, 256, 46, 1, 896, 47, 0, 256,
  48, 0, 512, 49, 1, 4032, 51, 1, 768, 52, 0, 1024, 55, 1, 3072,
  56, 0, 512, 60, 1, 1792, 61, 1, 512, 64, 1, 1792, 65, 0, 256,
  66, 1, 768, 81, 1, 1536, 82, 1, 1792, 84, 1, 1536, 86, 1, 3072,
  90, 1, 1024, 91, 1, 1024, 92, 1, 1536, 94, 1, 512,
  212, 1, 512, 234, 1, 1280, 254, 1, 512, 351, 0, 512, 353, 1, 896,
  380, 1, 512, 420, 0, 512, 852, 0, 256, 886, 1, 768, 966, 1, 512,
  971, 1, 768, 972, 1, 768,
];
const T2 = new Int16Array(100);
const T3 = new Int16Array(1000);
for (let i = 0; i < DATA.length; i += 3) {
  const code = DATA[i];
  const info = DATA[i + 2] | (DATA[i + 1] << 12);
  if (code >= 100) T3[code] = info;
  else if (code >= 10) T2[code] = info;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const inputName = readdirSync(inputDir).find((name) => name.endsWith(".in"));
if (!inputName) throw new Error("no .in file in input directory");
const buf = readFileSync(inputDir + "/" + inputName);
const len = buf.length;
let out = Buffer.allocUnsafe(len + 65536);
let op = 0;
const d = new Uint8Array(64); // digits of the current line
let pos = 0;

while (pos < len) {
  const lf = buf.indexOf(10, pos);
  let e = lf < 0 ? len : lf;
  const next = lf < 0 ? len : lf + 1;
  if (e > pos && buf[e - 1] === 13) e--; // CR of a CR LF line end

  if (op + 20 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2 + 1024);
    out.copy(bigger);
    out = bigger;
  }

  // Steps 1-2: scan the number part, checking the extension tail.
  let nd = 0;
  let plus = 0;
  let bad = 0;
  let i = pos;
  for (; i < e; i++) {
    const c = buf[i];
    if (c >= 48 && c <= 57) {
      d[nd++] = c - 48;
    } else if (c === 43) {
      // '+': only one, and no digit before it.
      if (plus || nd > 0) { bad = 1; break; }
      plus = 1;
    } else if (
      c === 32 || c === 9 || c === 45 || c === 46 || c === 47 ||
      c === 40 || c === 41
    ) {
      // noise: space, tab, hyphen, dot, slash, brackets
    } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 35) {
      // Extension tail: marker, blanks, 1-6 digits, blanks, end.
      if (c === 35) {
        i++;
      } else if ((c | 32) === 120) {
        i++; // x
      } else if ((c | 32) === 101) {
        // ext, ext. or extension
        if (
          i + 2 >= e ||
          (buf[i + 1] | 32) !== 120 ||
          (buf[i + 2] | 32) !== 116
        ) { bad = 1; break; }
        i += 3;
        if (i < e && buf[i] === 46) {
          i++; // ext.
        } else if (
          i + 6 <= e &&
          (buf[i] | 32) === 101 && (buf[i + 1] | 32) === 110 &&
          (buf[i + 2] | 32) === 115 && (buf[i + 3] | 32) === 105 &&
          (buf[i + 4] | 32) === 111 && (buf[i + 5] | 32) === 110
        ) {
          i += 6; // extension
        }
      } else {
        bad = 1;
        break;
      }
      while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
      let extDigits = 0;
      while (i < e && buf[i] >= 48 && buf[i] <= 57) { i++; extDigits++; }
      if (extDigits < 1 || extDigits > 6) { bad = 1; break; }
      while (i < e && (buf[i] === 32 || buf[i] === 9)) i++;
      if (i !== e) bad = 1;
      break;
    } else {
      bad = 1;
      break;
    }
  }

  // Step 3: international prefix.
  let start = 0;
  let nanp = 0;
  if (!bad && nd > 0) {
    if (plus) {
      start = 0;
    } else if (nd >= 2 && d[0] === 0 && d[1] === 0) {
      start = 2; // 00
    } else if (nd >= 3 && d[0] === 0 && d[1] === 1 && d[2] === 1) {
      start = 3; // 011
    } else if (d[0] === 0) {
      bad = 1; // trunk 0 naming no country
    } else if (nd === 10 && d[0] >= 2) {
      nanp = 1; // North American national number
    }
  } else {
    bad = 1;
  }

  if (bad) {
    out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
    out[op++] = 76; out[op++] = 73; out[op++] = 68; out[op++] = 10;
  } else if (nanp) {
    out[op++] = 43;
    out[op++] = 49;
    for (let j = 0; j < 10; j++) out[op++] = d[j] + 48;
    out[op++] = 10;
  } else {
    // Step 4: calling code (no code begins with another).
    const rem = nd - start;
    let codeLen = 0;
    let codeVal = 0;
    let info = 0;
    if (rem >= 1 && d[start] === 1) {
      codeLen = 1;
      codeVal = 1;
      info = 1024;
    } else if (rem >= 2) {
      const v2 = d[start] * 10 + d[start + 1];
      info = T2[v2];
      if (info) {
        codeLen = 2;
        codeVal = v2;
      } else if (rem >= 3) {
        const v3 = v2 * 10 + d[start + 2];
        info = T3[v3];
        if (info) {
          codeLen = 3;
          codeVal = v3;
        }
      }
    }
    let nat = start + codeLen;
    // Step 5: drop one trunk 0 where the table gives one.
    if (info & 4096 && nat < nd && d[nat] === 0) nat++;
    const natLen = nd - nat;
    // Step 6: national number (Italy, +39, may begin with 0).
    if (
      !info || natLen > 11 || ((info >> natLen) & 1) === 0 ||
      (codeVal !== 39 && d[nat] === 0) ||
      (codeVal === 1 && d[nat] < 2)
    ) {
      out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
      out[op++] = 76; out[op++] = 73; out[op++] = 68; out[op++] = 10;
    } else {
      // Step 7: +, calling code, national number.
      out[op++] = 43;
      for (let j = start; j < start + codeLen; j++) out[op++] = d[j] + 48;
      for (let j = nat; j < nd; j++) out[op++] = d[j] + 48;
      out[op++] = 10;
    }
  }
  pos = next;
}

const outputPath = outputDir + "/" + inputName.slice(0, -3) + ".out";
writeFileSync(outputPath, out.subarray(0, op));
chmodSync(outputPath, 0o644);
