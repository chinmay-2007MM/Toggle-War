import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import { env } from './config/env.js';
import apiRoutes, { createApiRouter } from './routes/index.js';

export function createApp(options = {}) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.frontendOrigin,
      credentials: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const router = options.rateLimiters ? createApiRouter(options) : createApiRouter();
  app.use('/api', router);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: 'Not Found',
      path: req.originalUrl,
    });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded ZIP archive exceeds the maximum allowed size.'
          : err.message;
      res.status(status).json({
        success: false,
        error: message,
        code: err.code,
      });
      return;
    }

    const status = err.statusCode || 500;
    const isInternal = status >= 500 && env.nodeEnv === 'production';
    res.status(status).json({
      success: false,
      error: isInternal ? 'Internal Server Error' : err.message || 'Internal Server Error',
      code: err.code || 'INTERNAL_ERROR',
    });
  });

  return app;
}
