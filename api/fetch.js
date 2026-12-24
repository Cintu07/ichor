import { answer } from '../lib/pull.js';
// vercel caps a function's reply at 4.5 mb, so bigger files have to be downloaded and opened by hand.
export default (req, res) => answer(req, res, new URL(req.url, 'http://x').searchParams.get('url'), 4.3e6);
