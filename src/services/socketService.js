const { repo } = require('../db/database');
const { sendChatPushNotification } = require('./notificationService');

// Track online socket counts and active calls in memory for instant presence & busy detection
const userSockets = new Map(); // userId -> Set<socketId>
const activeCallByUser = new Map(); // userId -> { callId, threadId, peerId, callType, startedAt, ringTimeout }

function isUserOnline(userId) {
  return (userSockets.get(userId)?.size || 0) > 0;
}

function emitCallEventToChat(io, { threadId, senderId, peerId, text }) {
  const msg = repo.addChatMessage({
    threadId,
    senderId,
    messageType: 'call_event',
    content: text
  });
  io.to(`user:${senderId}`).emit('chat:message', { threadId, message: msg });
  io.to(`user:${peerId}`).emit('chat:message', { threadId, message: msg });
}

function formatCallDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

function attachSocketServer(io) {
  // Authenticate every socket with OTP-verified Bearer token
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    const user = repo.getUserByToken(token);
    if (!user || !user.is_verified || user.is_banned) {
      return next(new Error('Unauthorized: Account blocked or not verified.'));
    }
    socket.user = user;
    next();
  });

  io.on('connection', socket => {
    const userId = socket.user.id;
    socket.join(`user:${userId}`);

    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(socket.id);
    repo.setUserOnline(userId, true);
    io.emit('presence:update', { userId, isOnline: true });

    // If an incoming call is currently ringing for this user while they were offline/background,
    // immediately deliver the full-screen incoming call screen the instant they reconnect!
    const pendingCall = activeCallByUser.get(userId);
    if (pendingCall && pendingCall.calleeId === userId && !pendingCall.answered) {
      const callerPublic = repo.sanitizePublicUser(repo.getUser(pendingCall.callerId));
      socket.emit('call:incoming', {
        callId: pendingCall.callId,
        threadId: pendingCall.threadId,
        callType: pendingCall.callType,
        caller: callerPublic
      });
    }

    // =========================================================================
    // 1. WHATSAPP-STYLE REAL-TIME CHAT EVENTS
    // =========================================================================
    socket.on('chat:send', ({ threadId, content, replyToId = null }, ack) => {
      try {
        const thread = repo.getThreadById(threadId);
        if (!thread || (thread.user_a_id !== userId && thread.user_b_id !== userId)) {
          return ack?.({ error: 'Invalid thread' });
        }
        const peerId = thread.user_a_id === userId ? thread.user_b_id : thread.user_a_id;
        if (!repo.canUsersChat(repo.getUser(userId), repo.getUser(peerId))) {
          return ack?.({ error: 'You can only message the app admin.' });
        }
        if (repo.isBlocked(userId, peerId)) {
          return ack?.({ error: 'Cannot message a blocked user.' });
        }
        const clean = String(content || '').trim().slice(0, 2000);
        if (!clean) return ack?.({ error: 'Message cannot be empty.' });

        const message = repo.addChatMessage({
          threadId,
          senderId: userId,
          messageType: 'text',
          content: clean,
          replyToId
        });

        // If peer is currently online, mark as delivered immediately
        if (isUserOnline(peerId)) {
          repo.markMessageDelivered(message.id);
          message.status = 'delivered';
        }

        const senderPublic = repo.sanitizePublicUser(repo.getUser(userId));
        io.to(`user:${userId}`).emit('chat:message', { threadId, message, sender: senderPublic });
        io.to(`user:${peerId}`).emit('chat:message', { threadId, message, sender: senderPublic });
        sendChatPushNotification({
          recipientId: peerId,
          senderName: senderPublic?.name,
          preview: clean,
          senderId: userId,
          threadId
        });
        ack?.({ ok: true, message });
      } catch (err) {
        ack?.({ error: err.message });
      }
    });

    socket.on('chat:typing', ({ threadId, isTyping }) => {
      const thread = repo.getThreadById(threadId);
      if (!thread || (thread.user_a_id !== userId && thread.user_b_id !== userId)) return;
      const peerId = thread.user_a_id === userId ? thread.user_b_id : thread.user_a_id;
      if (repo.isBlocked(userId, peerId)) return;
      io.to(`user:${peerId}`).emit('chat:typing', { threadId, userId, isTyping: Boolean(isTyping) });
    });

    socket.on('chat:read', ({ threadId }) => {
      const thread = repo.getThreadById(threadId);
      if (!thread || (thread.user_a_id !== userId && thread.user_b_id !== userId)) return;
      const peerId = thread.user_a_id === userId ? thread.user_b_id : thread.user_a_id;
      repo.markThreadRead(threadId, userId);
      io.to(`user:${peerId}`).emit('chat:read', { threadId, readerId: userId });
    });

    socket.on('chat:react', ({ threadId, messageId, emoji }) => {
      const updated = repo.toggleMessageReaction(messageId, userId, emoji);
      if (!updated) return;
      const thread = repo.getThreadById(threadId);
      if (!thread) return;
      const peerId = thread.user_a_id === userId ? thread.user_b_id : thread.user_a_id;
      io.to(`user:${userId}`).emit('chat:message-updated', { threadId, message: updated });
      io.to(`user:${peerId}`).emit('chat:message-updated', { threadId, message: updated });
    });

    socket.on('chat:delete', ({ threadId, messageId, scope = 'me' }) => {
      const updated = repo.deleteMessage(messageId, userId, scope);
      if (!updated) return;
      const thread = repo.getThreadById(threadId);
      if (!thread) return;
      const peerId = thread.user_a_id === userId ? thread.user_b_id : thread.user_a_id;
      io.to(`user:${userId}`).emit('chat:message-updated', { threadId, message: updated, scope });
      if (scope === 'everyone') {
        io.to(`user:${peerId}`).emit('chat:message-updated', { threadId, message: updated, scope });
      }
    });

    // =========================================================================
    // 2. FREE PEER-TO-PEER AUDIO & VIDEO CALL SIGNALING (WEBRTC)
    // =========================================================================
    socket.on('call:initiate', ({ threadId, peerId, callType = 'audio' }, ack) => {
      if (!peerId || peerId === userId) return ack?.({ error: 'Invalid callee.' });
      if (!repo.canUsersChat(repo.getUser(userId), repo.getUser(peerId))) {
        return ack?.({ error: 'You can only call the app admin.' });
      }
      if (repo.isBlocked(userId, peerId)) {
        return ack?.({ error: 'Call blocked due to privacy settings.' });
      }
      if (activeCallByUser.has(peerId)) {
        return ack?.({ error: 'Member is currently on another call (Busy).' });
      }

      const callLog = repo.createCallLog({ threadId, callerId: userId, calleeId: peerId, callType });
      const callerPublic = repo.sanitizePublicUser(repo.getUser(userId));

      // 45-second ring window (works even if callee is offline/background & wakes via Push!)
      const ringTimeout = setTimeout(() => {
        const cur = activeCallByUser.get(userId);
        if (cur && cur.callId === callLog.id && !cur.answered) {
          activeCallByUser.delete(userId);
          activeCallByUser.delete(peerId);
          repo.updateCallLog(callLog.id, { status: 'missed', durationSeconds: 0 });
          io.to(`user:${userId}`).emit('call:missed', { callId: callLog.id });
          io.to(`user:${peerId}`).emit('call:missed', { callId: callLog.id });
          emitCallEventToChat(io, {
            threadId,
            senderId: userId,
            peerId,
            text: `${callType === 'video' ? '📹' : '📞'} Missed ${callType} call`
          });
        }
      }, 45000);

      const stateObj = { callId: callLog.id, threadId, callerId: userId, calleeId: peerId, callType, answered: false, startedAt: null, ringTimeout };
      activeCallByUser.set(userId, stateObj);
      activeCallByUser.set(peerId, stateObj);

      // Always send high-priority background Push Notification (Native FCM + Web Push) so locked/offline phones ring immediately!
      sendChatPushNotification({
        recipientId: peerId,
        senderName: callerPublic?.name,
        preview: `${callType === 'video' ? '📹 Incoming Video Call' : '📞 Incoming Audio Call'} — Tap to Answer!`,
        senderId: userId,
        threadId,
        pushType: 'incoming_call',
        callType,
        callId: callLog.id
      });

      // Also emit over Socket.IO if currently connected
      io.to(`user:${peerId}`).emit('call:incoming', {
        callId: callLog.id,
        threadId,
        callType,
        caller: callerPublic
      });

      ack?.({ ok: true, callId: callLog.id });
    });

    socket.on('call:accept', ({ callId }) => {
      const call = activeCallByUser.get(userId);
      if (!call || call.callId !== callId) return;
      clearTimeout(call.ringTimeout);
      call.answered = true;
      call.startedAt = Date.now();
      repo.updateCallLog(call.callId, { status: 'answered', durationSeconds: 0 });
      io.to(`user:${call.callerId}`).emit('call:accepted', { callId, calleeId: userId });
    });

    socket.on('call:decline', ({ callId }) => {
      const call = activeCallByUser.get(userId);
      if (!call || call.callId !== callId) return;
      clearTimeout(call.ringTimeout);
      activeCallByUser.delete(call.callerId);
      activeCallByUser.delete(call.calleeId);
      repo.updateCallLog(call.callId, { status: 'declined', durationSeconds: 0 });
      io.to(`user:${call.callerId}`).emit('call:declined', { callId });
      emitCallEventToChat(io, {
        threadId: call.threadId,
        senderId: call.callerId,
        peerId: call.calleeId,
        text: `${call.callType === 'video' ? '📹' : '📞'} Declined ${call.callType} call`
      });
    });

    socket.on('call:end', ({ callId }) => {
      const call = activeCallByUser.get(userId);
      if (!call || (callId && call.callId !== callId)) return;
      clearTimeout(call.ringTimeout);
      activeCallByUser.delete(call.callerId);
      activeCallByUser.delete(call.calleeId);

      const otherId = call.callerId === userId ? call.calleeId : call.callerId;
      const durationSec = call.answered && call.startedAt ? (Date.now() - call.startedAt) / 1000 : 0;
      const finalStatus = call.answered ? 'ended' : 'missed';
      repo.updateCallLog(call.callId, { status: finalStatus, durationSeconds: durationSec });

      io.to(`user:${otherId}`).emit('call:ended', { callId: call.callId, durationSec });

      const label = call.answered
        ? `${call.callType === 'video' ? '📹' : '📞'} ${call.callType === 'video' ? 'Video' : 'Audio'} call • ${formatCallDuration(durationSec)}`
        : `${call.callType === 'video' ? '📹' : '📞'} Missed ${call.callType} call`;

      emitCallEventToChat(io, {
        threadId: call.threadId,
        senderId: call.callerId,
        peerId: call.calleeId,
        text: label
      });
    });

    // WebRTC SDP Offer / Answer / ICE Candidate Relay
    socket.on('webrtc:offer', ({ peerId, callId, offer }) => {
      io.to(`user:${peerId}`).emit('webrtc:offer', { fromUserId: userId, callId, offer });
    });

    socket.on('webrtc:answer', ({ peerId, callId, answer }) => {
      io.to(`user:${peerId}`).emit('webrtc:answer', { fromUserId: userId, callId, answer });
    });

    socket.on('webrtc:ice-candidate', ({ peerId, callId, candidate }) => {
      io.to(`user:${peerId}`).emit('webrtc:ice-candidate', { fromUserId: userId, callId, candidate });
    });

    // Disconnect cleanup
    socket.on('disconnect', () => {
      const set = userSockets.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          userSockets.delete(userId);
          repo.setUserOnline(userId, false);
          io.emit('presence:update', { userId, isOnline: false, lastSeenAt: new Date().toISOString() });

          // End any active call cleanly if user dropped
          const call = activeCallByUser.get(userId);
          if (call) {
            clearTimeout(call.ringTimeout);
            activeCallByUser.delete(call.callerId);
            activeCallByUser.delete(call.calleeId);
            const otherId = call.callerId === userId ? call.calleeId : call.callerId;
            io.to(`user:${otherId}`).emit('call:ended', { callId: call.callId, reason: 'peer_disconnected' });
          }
        }
      }
    });
  });
}

module.exports = { attachSocketServer };
