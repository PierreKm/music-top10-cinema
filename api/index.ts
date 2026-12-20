import { handle } from 'hono/vercel';
import { apiApp } from '../server/app.js';

export const config = {
  runtime: 'nodejs',
};

const handler = handle(apiApp);

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
export default handler;
