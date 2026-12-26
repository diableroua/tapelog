import { deflateRawSync } from 'node:zlib';

/**
 * A zip that holds one file, with a file name and an extra field to skip, as exchanges publish them. An empty file is
 * stored without packed data, as zip programs do.
 */
export function zipSingle(text: string, files = 1): Buffer {
  const body = text === '' ? Buffer.alloc(0) : deflateRawSync(text);
  const local = Buffer.alloc(30 + 8 + 4);
  local.write('PK\x03\x04', 'latin1');
  local.writeUInt16LE(8, 26);
  local.writeUInt16LE(4, 28);
  const entry = Buffer.alloc(46 + 8);
  entry.write('PK\x01\x02', 'latin1');
  entry.writeUInt32LE(body.length, 20);
  entry.writeUInt32LE(0, 42);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files, 10);
  end.writeUInt32LE(local.length + body.length, 16);
  return Buffer.concat([local, body, entry, end]);
}
