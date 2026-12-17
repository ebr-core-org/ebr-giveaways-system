import mongoose from 'mongoose';
import app from './src/app';
import connectDB from './src/config/db';
import { appVersion, port } from './src/config/env';
import logger from './src/config/logger';
import { syncAuditRetention } from './src/services/audit.service';

async function start() {
  try {
    await connectDB();
  } catch (err) {
    // Keep the API up so /api/health can report the DB problem.
    logger.error({ err }, 'Could not connect to MongoDB');
  }

  if (mongoose.connection.readyState === 1) {
    const retention = await syncAuditRetention().catch((err) => logger.error({ err }, 'Could not update how long activity is kept'));
    if (retention) logger.info(`Activity log now keeps entries ${Math.round(retention.to / 86400)} days`);
  }

  app.listen(port, () => logger.info(`Giveaways API ${appVersion} running at http://localhost:${port}/api`));
}

start();
