import { handleX402Request } from "../src/x402-handler.mjs";

export default async function handler(req, res) {
  const result = await handleX402Request(req);
  for (const [k, v] of Object.entries(result.headers || {})) {
    res.setHeader(k, v);
  }
  res.status(result.status).send(result.body);
}
