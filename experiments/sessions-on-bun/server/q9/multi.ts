// Q9: one binary with three entries. `<bin> __server` runs the server's main, `<bin> __dispatcher …` the
// dispatcher's (argv shifted so it sees its own arguments), anything else the command line `vibench`.
// The static import() strings let `bun build --compile` bundle all three. Not product code: no signing,
// no service wiring.
// Without this the server entry fails in a multi-entry bundle: @simplewebauthn/server → @peculiar/x509 → tsyringe
// needs reflect-metadata loaded first, and the bundle evaluates it too late (smoke-before-reflect.jsonl).
import '../../../../node_modules/.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata/Reflect.js';
const role = process.argv[2];
if (role === '__server') {
  process.argv.splice(2, 1);
  await import('../../../../apps/server/src/main.ts');
} else if (role === '__dispatcher') {
  process.argv.splice(2, 1);
  await import('../../../../apps/dispatcher/src/main.ts');
} else {
  await import('../../../../apps/cli/src/main.ts');
}
