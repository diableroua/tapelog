import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { unzipSingle } from './unzipSingle.ts';

const ROWS = '3635854614,44820.2,2.28,8543079154,8543079176,1797552000002,true\n';

it('unpacks a single-file zip', async () => {
	const body = deflateRawSync(ROWS);
	const local = Buffer.alloc(31);
	local.writeUInt16LE(1, 26);
	const entry = Buffer.alloc(47);
	entry.writeUInt32LE(body.length, 20);
	const end = Buffer.alloc(22);
	end.write('PK\x05\x06', 'latin1');
	end.writeUInt16LE(1, 10);
	end.writeUInt32LE(local.length + body.length, 16);
	expect((await unzipSingle(Buffer.concat([local, body, entry, end]))).toString()).toBe(ROWS);
});
