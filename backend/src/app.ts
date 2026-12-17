import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import logger from './config/logger';
import { clientOrigin, trustProxy } from './config/env';
import api from './routes';
import { notFound, errorHandler } from './middleware/error';

const app = express();

// Behind Render's proxy: read the user's address from X-Forwarded-For (config/env.ts trustProxy).
app.set('trust proxy', trustProxy);

// One log line per API request: method, URL, status, time taken and who made it.
app.use(
  pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url.startsWith('/api/health') },
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    customProps: (req) => (req.user ? { user: req.user.userId } : {}),
    customSuccessMessage: (req, res, ms) => `${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`,
    customErrorMessage: (req, res, err) => `${req.method} ${req.originalUrl} ${res.statusCode} ${err.message}`,
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  }),
);

app.use(cors({ origin: clientOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.use('/api', api);

// Serve the built frontend (npm run build in frontend/) so one port hosts the whole app.
// Any non-API path gets index.html and React Router takes it from there.
const clientDist = process.env.CLIENT_DIST || path.join(__dirname, '../../frontend/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use(notFound);
app.use(errorHandler);

export = app;
