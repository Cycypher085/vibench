// service-run in a process of its own, so that launcher.test.ts can signal it: argv[2] is a JSON of
// { service, home, osHome, command }; the environment is the host's. Exits with serviceRun's code.
import { serviceRun } from '../../../src/admin/launcher.ts';

const options = JSON.parse(process.argv[2]!);
process.exit(await serviceRun({ ...options, hostEnv: process.env }));
