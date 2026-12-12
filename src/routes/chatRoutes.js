const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { repo, UPLOADS_DIR } = require('../db/database');
const { requireVerifiedAuth } = require('../middleware/authMiddleware');
const { sendChatPushNotification } = require('../services/notificationService');

const router = express.Router();
router.use(requireVerifiedAuth);

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

// 1. Recent 1-on-1 Chats
router.get('/threads', (req, res) => {
  const threads = repo.listRecentThreads(req.user.id);
  const unreadTotal = repo.getTotalUnreadCount(req.user.id);
  res.json({ threads, unreadTotal });
});

// 2. All Verified Members Directory (mobile numbers strictly hidden)
router.get('/members', (req, res) => {
  const q = req.query.q || '';
  const members = repo.listVerifiedMembers(req.user.id, q);
  res.json({ members });
});

// 3. Open or create a 1-on-1 chat thread with another verified member
router.post('/threads/open', (req, res) => {
  const { peerId } = req.body || {};
  if (!peerId || peerId === req.user.id) {
    return res.status(400).json({ error: 'Valid verified member ID required.' });
  }
  const peer = repo.getUser(peerId);
  if (!peer || !peer.is_verified) {
    return res.status(404).json({ error: 'Verified member not found.' });
  }
  if (!repo.canUsersChat(req.user, peer)) {
    return res.status(403).json({ error: 'You can only chat with the app admin.' });
  }
  const thread = repo.getOrCreateThread(req.user.id, peerId);
  const isMuted = thread.user_a_id === req.user.id ? Boolean(thread.muted_by_a) : Boolean(thread.muted_by_b);

  res.json({
    thread: {
      id: thread.id,
      peer: {
        ...repo.sanitizePublicUser(peer),
        ...(repo.isOwnerUser(req.user) ? { phone_e164: peer.phone_e164 || '', is_banned: Boolean(peer.is_banned) } : {})
      },
      isMuted,
      isBlocked: repo.isBlocked(req.user.id, peerId)
    }
  });
});

// 4. Fetch messages in a thread & mark as read
router.get('/threads/:threadId/messages', (req, res) => {
  const thread = repo.getThreadById(req.params.threadId);
  if (!thread || (thread.user_a_id !== req.user.id && thread.user_b_id !== req.user.id)) {
    return res.status(404).json({ error: 'Chat thread not found.' });
  }
  const peerId = thread.user_a_id === req.user.id ? thread.user_b_id : thread.user_a_id;
  if (!repo.canUsersChat(req.user, repo.getUser(peerId))) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  repo.markThreadRead(thread.id, req.user.id);
  const messages = repo.getThreadMessages(thread.id, req.user.id, 100);
  res.json({ messages });
});

// 5. Upload Photo / Media Attachment
router.post('/threads/:threadId/media', mediaUpload.single('photo'), (req, res) => {
  const thread = repo.getThreadById(req.params.threadId);
  if (!thread || (thread.user_a_id !== req.user.id && thread.user_b_id !== req.user.id)) {
    return res.status(404).json({ error: 'Chat thread not found.' });
  }

  const peerId = thread.user_a_id === req.user.id ? thread.user_b_id : thread.user_a_id;
  if (!repo.canUsersChat(req.user, repo.getUser(peerId))) {
    return res.status(403).json({ error: 'You can only message the app admin.' });
  }
  if (repo.isBlocked(req.user.id, peerId)) {
    return res.status(403).json({ error: 'Cannot send media to a blocked user.' });
  }

  if (!req.file || !req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({ error: 'Only image files are supported.' });
  }

  const ext = req.file.mimetype.includes('png') ? 'png' : req.file.mimetype.includes('webp') ? 'webp' : 'jpg';
  const filename = `chat_${crypto.randomBytes(8).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), req.file.buffer);

  const caption = String(req.body.caption || '').trim().slice(0, 300);
  const replyToId = req.body.replyToId || null;

  const message = repo.addChatMessage({
    threadId: thread.id,
    senderId: req.user.id,
    messageType: 'image',
    content: caption,
    replyToId,
    media: {
      fileUrl: `/uploads/${filename}`,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      caption
    }
  });

  // Broadcast via Socket.IO if available
  const io = req.app.get('io');
  const senderPublic = repo.sanitizePublicUser(req.user);
  if (io) {
    io.to(`user:${peerId}`).emit('chat:message', { threadId: thread.id, message, sender: senderPublic });
    io.to(`user:${req.user.id}`).emit('chat:message', { threadId: thread.id, message, sender: senderPublic });
  }
  sendChatPushNotification({
    recipientId: peerId,
    senderName: senderPublic?.name,
    preview: `📷 ${caption || 'Sent a photo'}`,
    senderId: req.user.id,
    threadId: thread.id
  });

  res.json({ ok: true, message });
});

// 6. Toggle Mute Thread
router.post('/threads/:threadId/mute', (req, res) => {
  const muted = repo.toggleMuteThread(req.params.threadId, req.user.id);
  res.json({ ok: true, isMuted: Boolean(muted) });
});

// 7. Block / Unblock / Report User (Owner Block = Permanent App Ban until Unblocked)
router.post('/block', (req, res) => {
  const { targetUserId, reason = '' } = req.body || {};
  if (!targetUserId) return res.status(400).json({ error: 'targetUserId required' });
  repo.blockUser(req.user.id, targetUserId, { reason, isReport: false });

  if (repo.isOwnerUser(req.user) && !repo.isOwnerUser(repo.getUser(targetUserId))) {
    repo.banUser(targetUserId);
    const io = req.app.get('io');
    if (io) {
      io.to(`user:${targetUserId}`).emit('account:banned', {
        message: 'Your account has been blocked by the admin.'
      });
      io.in(`user:${targetUserId}`).disconnectSockets(true);
    }
  }
  res.json({ ok: true, blocked: true });
});

router.post('/unblock', (req, res) => {
  const { targetUserId } = req.body || {};
  if (!targetUserId) return res.status(400).json({ error: 'targetUserId required' });
  repo.unblockUser(req.user.id, targetUserId);
  if (repo.isOwnerUser(req.user)) {
    repo.unbanUser(targetUserId);
  }
  res.json({ ok: true, blocked: false });
});

router.post('/report', (req, res) => {
  const { targetUserId, reason = 'Inappropriate behavior' } = req.body || {};
  if (!targetUserId) return res.status(400).json({ error: 'targetUserId required' });
  repo.blockUser(req.user.id, targetUserId, { reason, isReport: true });
  if (repo.isOwnerUser(req.user) && !repo.isOwnerUser(repo.getUser(targetUserId))) {
    repo.banUser(targetUserId);
    const io = req.app.get('io');
    if (io) {
      io.to(`user:${targetUserId}`).emit('account:banned', {
        message: 'Your account has been blocked by the admin.'
      });
      io.in(`user:${targetUserId}`).disconnectSockets(true);
    }
  }
  res.json({ ok: true, reported: true });
});

// 8. Owner-Only: Permanently Delete a User Account + Chats (SQLite + Firebase Cloud)
router.post('/delete-account', (req, res) => {
  if (!repo.isOwnerUser(req.user)) {
    return res.status(403).json({ error: 'Only the admin can delete user accounts.' });
  }
  const { targetUserId } = req.body || {};
  if (!targetUserId || targetUserId === req.user.id) {
    return res.status(400).json({ error: 'Valid targetUserId required.' });
  }
  const target = repo.getUser(targetUserId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (repo.isOwnerUser(target)) {
    return res.status(400).json({ error: 'Cannot delete admin account.' });
  }

  const io = req.app.get('io');
  if (io) {
    io.to(`user:${targetUserId}`).emit('account:banned', {
      message: 'Your account has been deleted by the admin.'
    });
    io.in(`user:${targetUserId}`).disconnectSockets(true);
  }

  const result = repo.deleteUserAccount(targetUserId);
  res.json({ ok: true, deleted: Boolean(result.deleted) });
});

module.exports = router;
