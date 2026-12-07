const express = require('express');
const { repo } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');

const router = express.Router();
router.use(requireVerifiedAuth);

router.get('/dashboard', (req, res) => {
  const userId = req.user.id;
  res.json({
    user: repo.sanitizePublicUser(repo.getUser(userId)),
    streaks: repo.getStreakStats(userId),
    weaknesses: repo.getWeaknessSummary(userId),
    mistakes: repo.getActiveMistakes(userId, 30),
    vocabulary: repo.getVocabulary(userId, 30),
    recentSessions: repo.getRecentSessions(userId, 10)
  });
});

router.post('/mistakes/:id/master', (req, res) => {
  repo.markMistakeMastered(req.params.id, req.user.id);
  res.json({ ok: true });
});

router.put('/profile', (req, res) => {
  const user = repo.updateUser(req.user.id, req.body || {});
  res.json({ user: repo.sanitizePublicUser(user) });
});

module.exports = router;
