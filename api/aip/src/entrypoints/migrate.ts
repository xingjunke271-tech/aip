import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { readConfig } from '../infrastructure/config.js';
import { createInfrastructure } from '../infrastructure/connections.js';

const infrastructure = createInfrastructure(readConfig());
try {
  await migrate(infrastructure.db, { migrationsFolder: './drizzle' });
  console.log('Database migrations completed');
} finally {
  await infrastructure.close();
}
