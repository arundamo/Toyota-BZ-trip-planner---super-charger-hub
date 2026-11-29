import { elevationHandler } from '../src/server/corridorService';

export default async function handler(req: any, res: any) {
  return elevationHandler(req, res);
}
