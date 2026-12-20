import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { parseAggTrades } from './parseAggTrades.ts';
import { unzipSingle } from './unzipSingle.ts';

const HEADER = 'agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker\n';
// The first row comes from the 2026-12-18 archive.
const ROWS =
	'3635854614,44820.2,2.28,8543079154,8543079176,1797552000002,true\n' +
	'3635854615,44820.3,0.001,8543079177,8543079177,1797552000010,false';
const EXPECTED = [
	{ id: 3635854614, ts: 1797552000002, price: 44820.2, qty: 2.28, side: -1 },
	{ id: 3635854615, ts: 1797552000010, price: 44820.3, qty: 0.001, side: 1 },
];

it('parses rows with and without a header', () => {
	expect([...parseAggTrades(Buffer.from(HEADER + ROWS))]).toEqual(EXPECTED);
	expect([...parseAggTrades(Buffer.from(`${ROWS}\n`))]).toEqual(EXPECTED);
});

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
