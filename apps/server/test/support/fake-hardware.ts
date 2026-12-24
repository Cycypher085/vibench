// Preload for every test file (bunfig.toml): a Server that has joined the relay reads the Mac's hardware
// identifier when it starts, and no test needs the real one or the `ioreg` process behind it. Assigned, not a spy,
// so a test's own vi.spyOn(hardware, 'read') lies over it and vi.restoreAllMocks() comes back to it.
import { hardware } from '../../src/relay/machine.ts';

hardware.read = async () => '00000000-1111-2222-3333-444444444444';
