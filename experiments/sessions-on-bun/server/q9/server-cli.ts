// Q9: the server and the command line in one binary, the dispatcher separate (it is also what a sub-device
// downloads). `<bin> __server` runs the server, anything else is `vibench`.
// Without this the server entry fails in a multi-entry bundle: @simplewebauthn/server → @peculiar/x509 → tsyringe
// needs reflect-metadata loaded first, and the bundle evaluates it too late (smoke-before-reflect.jsonl).
import '../../../../node_modules/.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata/Reflect.js';
const role = process.argv[2];
if (role === '__server') {
  process.argv.splice(2, 1);
  await import('../../../../apps/server/src/main.ts');
} else {
  await import('../../../../apps/cli/src/main.ts');
}
