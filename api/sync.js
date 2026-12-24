import { shelf, blobStore } from '../lib/shelf.js';
const E = process.env;
export default (req, res) => shelf(req, res, () => blobStore(E.BLOB_READ_WRITE_TOKEN || req.headers['x-vercel-oidc-token'], E.BLOB_STORE_ID));
