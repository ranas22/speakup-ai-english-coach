const { repo } = require('../db/database');

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.headers['x-auth-token']) return String(req.headers['x-auth-token']).trim();
  return null;
}

function requireVerifiedAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please verify your mobile number with OTP.' });
  }
  const user = repo.getUserByToken(token);
  if (!user || !user.is_verified || user.is_banned) {
    return res.status(401).json({ error: 'Session blocked or expired. Please sign in.' });
  }
  req.user = user;
  next();
}

module.exports = { extractToken, requireVerifiedAuth };
