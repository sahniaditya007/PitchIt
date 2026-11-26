import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { getDb } from './db.js';
import { routerApiRouter } from './routes/router.js';
import { sessionsRouter } from './routes/sessions.js';
import { toolsRouter } from './routes/tools.js';
import { webhooksRouter } from './routes/webhooks.js';
import { logTunnelStartupDiagnostics } from './utils/tunnelHealth.js';
import type { RequestWithRawBody } from './utils/webhookAuth.js';

export function createApp() {
  getDb();

  const app = express();
  app.use(
    cors({
      exposedHeaders: ['X-Client-Id'],
    }),
  );
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf.toString('utf8');
      },
    }),
  );

  app.get(['/health', '/api/health'], (_req, res) => {
    res.json({ ok: true, service: 'pitchit-diligence-hotline' });
  });

  app.use('/api', sessionsRouter);
  app.use('/api', routerApiRouter);
  app.use('/api/tools', toolsRouter);
  app.use('/api/webhooks', webhooksRouter);

  // Serve built frontend in production
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDist = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/health') {
        next();
        return;
      }
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  return app;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const app = createApp();
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`PitchIt API listening on http://0.0.0.0:${config.port}`);
    logTunnelStartupDiagnostics(config.publicBaseUrl);
  });
}
