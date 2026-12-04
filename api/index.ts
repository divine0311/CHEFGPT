import type { Request, Response } from 'express';
import vercelHandler from '../server.js';

// Vercel serverless entry. On Vercel, `server.ts` does not start its own
// `app.listen` (IS_VERCEL is set); we reuse the same Express app.
export default function handler(req: Request, res: Response) {
  return vercelHandler(req, res);
}
