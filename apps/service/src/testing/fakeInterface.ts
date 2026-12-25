import { connect } from 'node:net';

// Stands in for Next in startInterface.test.ts. It connects to the port it is given, tells how it was started, and
// does what it is told there. The connection ends with this process, which is how the test sees its end.
const args = process.argv.slice(2);
const { TAPELOG_SERVICE_URL, NEXT_TELEMETRY_DISABLED, BUILD_CODE } = process.env;
if (args[0] === 'build') process.exit(Number(BUILD_CODE));
const socket = connect(Number(args.at(-1)), '127.0.0.1', () => {
  socket.write(JSON.stringify({ args, TAPELOG_SERVICE_URL, NEXT_TELEMETRY_DISABLED }));
});
socket.on('data', (command) => {
  if (String(command) === 'exit') process.exit(3);
  process.send!(String(command));
});
socket.on('error', () => {});
socket.on('close', () => process.exit()); // the test is over
