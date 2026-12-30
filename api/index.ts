import { handle } from '../server/router.js';

export function GET(req: Request) { return handle(req); }
