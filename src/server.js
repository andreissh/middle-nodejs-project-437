import createApp from './app.js';
import { getConfig } from './config.js';
import { createPool } from './db.js';
import { runMigrations } from './migrations.js';
import {
  captureUnexpectedError,
  flushMonitoring,
  initMonitoring,
} from './monitoring.js';
import { seedCatalog } from './seed.js';

const config = getConfig();
initMonitoring(config.monitoringDsn);
const pool = createPool(config.databaseUrl);
const app = createApp(pool, { logger: true });

let isShuttingDown = false;

const shutdown = async (signal) => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  app.log.info({ signal }, 'Shutting down');

  try {
    await app.close();
    await flushMonitoring();
    await pool.end();
    process.exit(0);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

try {
  const appliedMigrations = await runMigrations(pool);
  app.log.info({ appliedMigrations }, 'Database migrations applied');
  const seededCatalog = await seedCatalog(pool);
  app.log.info(seededCatalog, 'Catalog seed applied');
  await app.listen({ port: config.port, host: '0.0.0.0' });
  } catch (error) {
    captureUnexpectedError(error);
    app.log.error(error);
    await flushMonitoring();
    await pool.end();
    process.exit(1);
  }

process.once('SIGINT', () => {
  void shutdown('SIGINT');
});
process.once('SIGTERM', () => {
  void shutdown('SIGTERM');
});
