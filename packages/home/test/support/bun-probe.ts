// Run by home.test.ts under Bun, whose os.userInfo() returns $HOME instead of the user database's entry.
// Prints what the guard sees: the production home, and whether the given root is refused.
import { assertHomeAllowed, productionHome } from '../../src/index.ts';

const root = process.argv[2];
if (!root) throw new Error('usage: bun-probe.ts <root>');
let refused = false;
try {
  assertHomeAllowed(root, false);
} catch {
  refused = true;
}
console.log(JSON.stringify({ production: productionHome(), refused }));
