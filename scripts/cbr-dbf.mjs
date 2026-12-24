import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
export function readDbf(file, member) {
  const archive = ".local/cbr/" + file;
  const buf = execFileSync("tar", ["-xOf", archive, member], { maxBuffer: 64 * 1024 * 1024 });
  const header = buf.readUInt16LE(8),
    size = buf.readUInt16LE(10),
    count = buf.readUInt32LE(4);
  const fields = [];
  let offset = 1;
  for (let i = 32; i < header && buf[i] !== 13; i += 32) {
    const name = buf.toString("ascii", i, i + 11).split("\0")[0];
    const width = buf[i + 16];
    fields.push({ name, width, offset });
    offset += width;
  }
  if (offset !== size || header + size * count > buf.length) throw Error("DBF length");
  const text = new TextDecoder("ibm866");
  const result = [];
  for (let i = 0; i < count; i++) {
    const start = header + i * size;
    if (buf[start] === 42) continue;
    const row = {};
    for (const f of fields)
      row[f.name] = text
        .decode(buf.subarray(start + f.offset, start + f.offset + f.width))
        .replace(/\0+$/, "")
        .trim();
    result.push(row);
  }
  return result;
}
