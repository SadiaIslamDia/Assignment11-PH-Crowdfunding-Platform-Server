const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getCollections } = require('../config/db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

function signAccessToken(user) {
  return jwt.sign(
    {
      email: user.user_email,
      role: user.role,
      name: user.display_name,
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password, ...safeUser } = user;
  return safeUser;
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, photoUrl, password, role } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({ message: 'All required fields must be provided' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }

    if (password.length < 6 || !/[A-Z]/.test(password) || !/[0-9a-z]/.test(password)) {
      return res.status(400).json({
        message: 'Password must be at least 6 characters and include an uppercase letter',
      });
    }

    if (!['Supporter', 'Creator'].includes(role)) {
      return res.status(400).json({ message: 'Role must be either Supporter or Creator' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { usersCollection } = await getCollections();
    const existing = await usersCollection.findOne({ user_email: normalizedEmail });

    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    // Supporter gets 50 credits, Creator gets 20 credits on registration only
    const initialCredits = role === 'Supporter' ? 50 : 20;

    const newUser = {
      display_name: name.trim(),
      user_email: normalizedEmail,
      photo_url: photoUrl?.trim() || 'https://i.ibb.co/4pDNDk1/avatar.png',
      password: hashedPassword,
      role,
      credits: initialCredits,
      raised_credits: 0,
      created_at: new Date(),
    };

    const result = await usersCollection.insertOne(newUser);
    const createdUser = { ...newUser, _id: result.insertedId };
    const token = signAccessToken(createdUser);

    return res.status(201).json({
      message: 'Registration successful',
      token,
      user: sanitizeUser(createdUser),
    });
  } catch (error) {
    return res.status(500).json({ message: 'Registration failed', error: error.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { usersCollection } = await getCollections();
    const user = await usersCollection.findOne({ user_email: normalizedEmail });

    if (!user || !user.password) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = signAccessToken(user);
    return res.json({
      message: 'Login successful',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return res.status(500).json({ message: 'Login failed', error: error.message });
  }
});

// POST /api/auth/google
router.post('/google', async (req, res) => {
  try {
    const { name, email, photoUrl, role } = req.body;
    if (!email) {
      return res.status(400).json({ message: 'Google account email is required' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { usersCollection } = await getCollections();
    let user = await usersCollection.findOne({ user_email: normalizedEmail });

    if (!user) {
      const assignedRole = ['Supporter', 'Creator'].includes(role) ? role : 'Supporter';
      const initialCredits = assignedRole === 'Supporter' ? 50 : 20;

      const newUser = {
        display_name: name?.trim() || normalizedEmail.split('@')[0],
        user_email: normalizedEmail,
        photo_url: photoUrl || 'https://i.ibb.co/4pDNDk1/avatar.png',
        role: assignedRole,
        credits: initialCredits,
        raised_credits: 0,
        auth_provider: 'google',
        created_at: new Date(),
      };

      const result = await usersCollection.insertOne(newUser);
      user = { ...newUser, _id: result.insertedId };
    }

    const token = signAccessToken(user);
    return res.json({
      message: 'Google authentication successful',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    return res.status(500).json({ message: 'Google login failed', error: error.message });
  }
});

// GET /api/auth/me
router.get('/me', verifyToken, async (req, res) => {
  return res.json({ user: req.user });
});

module.exports = router;
