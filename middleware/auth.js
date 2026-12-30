const jwt = require('jsonwebtoken');
const { getCollections } = require('../config/db');

/**
 * Verifies the Bearer JWT token from the Authorization header
 * and attaches the decoded user + fresh database record to req.user.
 */
async function verifyToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized access: missing token' });
    }

    const token = authHeader.split(' ')[1];
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(500).json({ message: 'Server configuration error' });
    }

    const decoded = jwt.verify(token, secret);
    const { usersCollection } = await getCollections();
    const user = await usersCollection.findOne(
      { user_email: decoded.email },
      { projection: { password: 0 } }
    );

    if (!user) {
      return res.status(401).json({ message: 'Unauthorized access: user not found' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Unauthorized access: invalid or expired token' });
  }
}

function verifyRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Forbidden: requires ${allowedRoles.join(' or ')} role`,
      });
    }
    next();
  };
}

const verifySupporter = verifyRole('Supporter');
const verifyCreator = verifyRole('Creator');
const verifyAdmin = verifyRole('Admin');

module.exports = {
  verifyToken,
  verifyRole,
  verifySupporter,
  verifyCreator,
  verifyAdmin,
};
