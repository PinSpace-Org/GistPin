import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { correlationStore } from '../logger/correlation-id.store';

const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const raw = req.headers['x-correlation-id'];
    const candidate = Array.isArray(raw) ? raw[0] : raw;
    const id = typeof candidate === 'string' && SAFE_ID.test(candidate) ? candidate : randomUUID();
    res.setHeader('x-correlation-id', id);
    correlationStore.run({ id }, next);
  }
}
