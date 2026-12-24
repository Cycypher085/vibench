import type { AgentId } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import type { AgentDriver } from './interface.ts';

export class DriverRegistry {
  private readonly drivers: Map<AgentId, AgentDriver>;
  constructor(drivers: AgentDriver[]) { this.drivers = new Map(drivers.map(driver => [driver.agent, driver])); }
  all(): AgentDriver[] { return [...this.drivers.values()]; }
  get(agent: AgentId): AgentDriver {
    const driver = this.drivers.get(agent);
    if (!driver) throw new CommandError('agent_not_found', `agent ${agent} is not available`);
    return driver;
  }
}
