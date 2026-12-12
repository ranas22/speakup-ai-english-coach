import { api, getAuthToken } from './api.js';
import { P2PCallEngine } from './p2pCallEngine.js';

const $ = id => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLastSeen(iso) {
  if (!iso) return 'Offline';
  try {
    const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return 'Active just now';
    if (diffSec < 3600) return `Last seen ${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `Last seen ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return `Last seen ${d.toLocaleDateString()}`;
  } catch {
    return 'Offline';
  }
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso.endsWith('Z') ? iso : iso + 'Z');
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Compress image client-side before upload (max 1280px, JPEG 0.78)
 */
async function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error('Image compression failed'))),
        'image/jpeg',
        0.78
      );
    };
    img.onerror = () => reject(new Error('Invalid image file'));
    img.src = url;
  });
}

export function createChatController({ showToast, switchView, getCurrentUser }) {
  let socket = null;
  let p2pEngine = null;
  let activeThread = null;
  let activeMessages = [];
  let replyToMsg = null;
  let selectedMsg = null;
  let pendingPhotoBlob = null;
  let typingTimer = null;

  function playMessageDing() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1180, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
      setTimeout(() => ctx.close().catch(() => {}), 300);
    } catch {}
  }

  function showRealtimeChatNotification({ sender, message }) {
    const senderName = sender?.name || 'New Message';
    const preview = message.message_type === 'image' ? `📷 ${message.content || 'Photo'}` : (message.content || '');
    playMessageDing();

    // 1. In-app clickable top banner
    const banner = $('realtimeNotifBanner');
    if (banner) {
      $('rtNotifAvatar').src = sender?.avatar_url || '/icon-192.png';
      $('rtNotifTitle').textContent = senderName;
      $('rtNotifBody').textContent = preview;
      banner.classList.remove('hidden');
      banner.onclick = () => {
        banner.classList.add('hidden');
        if (sender?.id) openThreadWithPeer(sender.id);
      };
      clearTimeout(banner._t);
      banner._t = setTimeout(() => banner.classList.add('hidden'), 5000);
    }

    // 2. Native Browser Notification if tab is hidden & permission granted
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(`💬 ${senderName}`, { body: preview, icon: '/icon-192.png' });
        n.onclick = () => {
          window.focus();
          if (sender?.id) openThreadWithPeer(sender.id);
        };
      } catch {}
    }
  }

  function connectSocket() {
    if (socket) socket.disconnect();
    const token = getAuthToken();
    if (!token || typeof window.io === 'undefined') return;

    socket = window.io({
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 5000,
      transports: ['websocket', 'polling']
    });
    p2pEngine = new P2PCallEngine({ socket, showToast });

    socket.on('connect_error', () => {
      const latestToken = getAuthToken();
      if (latestToken && socket) {
        socket.auth = { token: latestToken };
      }
    });

    // Reconnect immediately when mobile app returns to foreground or network switches
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && socket && !socket.connected) {
        socket.auth = { token: getAuthToken() };
        socket.connect();
      }
    });
    window.addEventListener('online', () => {
      if (socket && !socket.connected) {
        socket.auth = { token: getAuthToken() };
        socket.connect();
      }
    });

    socket.on('chat:message', ({ threadId, message, sender }) => {
      const me = getCurrentUser();
      const isFromOther = me && message.sender_id !== me.id;
      const isViewingThisThread = activeThread && activeThread.id === threadId && !document.hidden;

      if (activeThread && activeThread.id === threadId) {
        const exists = activeMessages.some(m => m.id === message.id);
        if (!exists) {
          activeMessages.push(message);
          renderMessages();
        }
        if (isFromOther && !document.hidden) {
          socket.emit('chat:read', { threadId });
        }
      } else {
        loadRecentChats();
      }

      if (isFromOther && !isViewingThisThread) {
        showRealtimeChatNotification({ sender, message });
      }
    });

    socket.on('chat:message-updated', ({ threadId, message }) => {
      if (activeThread && activeThread.id === threadId) {
        const idx = activeMessages.findIndex(m => m.id === message.id);
        if (idx >= 0) {
          const me = getCurrentUser();
          if (message.deletedForUsers?.includes(me?.id)) {
            activeMessages.splice(idx, 1);
          } else {
            activeMessages[idx] = message;
          }
          renderMessages();
        }
      }
    });

    socket.on('chat:typing', ({ threadId, isTyping }) => {
      if (activeThread && activeThread.id === threadId) {
        $('waPeerStatus').textContent = isTyping
          ? 'typing...'
          : activeThread.peer.is_online
          ? 'online'
          : 'offline';
      }
    });

    socket.on('chat:read', ({ threadId }) => {
      if (activeThread && activeThread.id === threadId) {
        activeMessages.forEach(m => {
          m.status = 'read';
        });
        renderMessages();
      }
    });

    socket.on('account:banned', ({ message } = {}) => {
      try {
        localStorage.removeItem('speakup_auth_token');
        localStorage.removeItem('speakup_saved_login_v2');
      } catch {}
      socket?.disconnect();
      $('appShell')?.classList.add('hidden');
      $('authGate')?.classList.remove('hidden');
      $('otpStepPhone')?.classList.remove('hidden');
      $('otpStepProfile')?.classList.add('hidden');
      showToast(message || 'Your account has been blocked by the admin.', 6000);
    });

    socket.on('presence:update', ({ userId, isOnline, lastSeenAt }) => {
      if (activeThread && activeThread.peer.id === userId) {
        activeThread.peer.is_online = isOnline;
        activeThread.peer.last_seen_at = lastSeenAt || new Date().toISOString();
        $('waPeerStatus').textContent = isOnline ? 'online' : formatLastSeen(activeThread.peer.last_seen_at);
      }
      // Refresh visible lists live so online dots update immediately!
      if (!$('membersDirList').classList.contains('hidden')) {
        loadMembersDirectory($('memberSearchInput').value);
      }
      if (!$('recentChatsList').classList.contains('hidden')) {
        loadRecentChats();
      }
    });
  }

  function updateUnreadBadge(count) {
    const badge = $('navChatBadge');
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('hidden', !count || count <= 0);
  }

  function renderRecentThreadsList(threads) {
    const list = $('recentChatsList');
    if (!threads.length) {
      list.innerHTML = `<div class="panel" style="text-align:center;"><p class="muted">No conversations yet! Switch to <strong>All Verified Members</strong> to start practicing English with other learners.</p></div>`;
      return;
    }
    list.innerHTML = '';
    threads.forEach(t => {
      const row = document.createElement('div');
      row.className = 'wa-row';
      row.innerHTML = `
        <div class="avatar-wrap">
          <img class="avatar-md" src="${escapeHtml(t.peer.avatar_url)}" alt="" />
          ${t.peer.is_online ? '<span class="online-dot"></span>' : ''}
        </div>
        <div class="wa-row-body">
          <div class="wa-row-top">
            <strong>${escapeHtml(t.peer.name)} ${t.isMuted ? '🔕' : ''}${t.peer.is_banned || t.isBlocked ? ' 🚫' : ''}</strong>
            <span class="wa-time">${formatTime(t.lastMessageAt)}</span>
          </div>
          ${t.peer.phone_e164 ? `<div style="font-size:11.5px;color:#4f46e5;font-weight:700;margin:1px 0 2px;">📞 ${escapeHtml(t.peer.phone_e164)}</div>` : ''}
          <div class="wa-row-sub">
            <span class="wa-preview">${escapeHtml(t.lastMessagePreview || '')}</span>
            ${t.unreadCount > 0 ? `<span class="wa-unread">${t.unreadCount}</span>` : ''}
          </div>
        </div>
      `;
      row.onclick = () => openThreadWithPeer(t.peer.id);
      list.appendChild(row);
    });
  }

  async function loadRecentChats() {
    // Instant cache render so recent chats never look empty while waking up
    try {
      const cached = JSON.parse(localStorage.getItem('speakup_recent_chats_cache') || 'null');
      if (Array.isArray(cached) && cached.length) renderRecentThreadsList(cached);
    } catch {}

    try {
      const { threads, unreadTotal } = await api.getChatThreads();
      updateUnreadBadge(unreadTotal);
      localStorage.setItem('speakup_recent_chats_cache', JSON.stringify(threads || []));
      renderRecentThreadsList(threads || []);
    } catch (err) {
      console.warn('loadRecentChats error:', err);
    }
  }

  async function loadMembersDirectory(query = '') {
    try {
      const { members } = await api.getVerifiedMembers(query);
      const list = $('membersDirList');
      if (!members.length) {
        list.innerHTML = `<div class="panel" style="text-align:center;"><p class="muted">No verified members matched your search.</p></div>`;
        return;
      }
      list.innerHTML = '';
      members.forEach(m => {
        const row = document.createElement('div');
        row.className = 'wa-row';
        row.innerHTML = `
          <div class="avatar-wrap">
            <img class="avatar-md" src="${escapeHtml(m.avatar_url)}" alt="" />
            ${m.is_online ? '<span class="online-dot"></span>' : ''}
          </div>
          <div class="wa-row-body">
            <div class="wa-row-top">
              <strong>${escapeHtml(m.name)} ${m.is_banned || m.isBlocked ? '<span style="color:#dc2626;font-size:11px;">🚫 Blocked</span>' : ''}</strong>
              <span class="level-badge">${escapeHtml(m.english_level)}</span>
            </div>
            ${m.phone_e164 ? `<div style="font-size:12px;color:#4f46e5;font-weight:700;margin:2px 0;">📞 ${escapeHtml(m.phone_e164)}</div>` : ''}
            <div class="wa-row-sub">
              <span class="wa-preview">${escapeHtml(m.bio || 'Verified English Learner')}</span>
              <span class="wa-time">${m.is_online ? '🟢 Online' : formatLastSeen(m.last_seen_at)}</span>
            </div>
          </div>
        `;
        row.onclick = () => openThreadWithPeer(m.id);
        list.appendChild(row);
      });
    } catch (err) {
      showToast(err.message);
    }
  }

  async function openThreadWithPeer(peerId) {
    try {
      const { thread } = await api.openChatThread(peerId);
      activeThread = thread;
      replyToMsg = null;
      $('waReplyBar').classList.add('hidden');
      $('waDropdown').classList.add('hidden');

      $('waPeerAvatar').src = thread.peer.avatar_url;
      $('waPeerName').textContent = thread.peer.phone_e164
        ? `${thread.peer.name} (${thread.peer.phone_e164})`
        : thread.peer.name;
      $('waPeerStatus').textContent = thread.peer.is_online ? 'online' : formatLastSeen(thread.peer.last_seen_at);
      $('waBlockedBar').classList.toggle('hidden', !thread.isBlocked);
      $('waComposer').classList.toggle('hidden', thread.isBlocked);
      const isOwner = Boolean(getCurrentUser()?.is_owner);
      $('waDeleteUserBtn')?.classList.toggle('hidden', !isOwner);

      switchView('chat-thread');

      const { messages } = await api.getThreadMessages(thread.id);
      activeMessages = messages || [];
      renderMessages();
      socket?.emit('chat:read', { threadId: thread.id });
      loadRecentChats();
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderMessages() {
    const feed = $('waMessagesFeed');
    const me = getCurrentUser();
    feed.innerHTML = '';

    activeMessages.forEach(m => {
      if (m.message_type === 'call_event') {
        const pill = document.createElement('div');
        pill.className = 'wa-call-pill';
        pill.textContent = `${m.content} • ${formatTime(m.created_at)}`;
        feed.appendChild(pill);
        return;
      }

      const isOut = me && m.sender_id === me.id;
      const bubble = document.createElement('div');
      bubble.className = `wa-bubble ${isOut ? 'out' : 'in'} ${m.deleted_for_everyone ? 'deleted' : ''}`;

      let inner = '';
      if (m.replyTo && !m.deleted_for_everyone) {
        inner += `<div class="wa-quote">${escapeHtml(m.replyTo.content)}</div>`;
      }
      if (m.message_type === 'image' && m.media && !m.deleted_for_everyone) {
        inner += `<img class="wa-img" src="${escapeHtml(m.media.file_url)}" alt="Shared photo" />`;
      }
      if (m.content) {
        inner += `<div>${escapeHtml(m.content)}</div>`;
      }

      // Status ticks for outgoing messages
      let tickHtml = '';
      if (isOut) {
        if (m.status === 'read') tickHtml = `<span class="tick-read">✓✓</span>`;
        else if (m.status === 'delivered') tickHtml = `<span>✓✓</span>`;
        else tickHtml = `<span>✓</span>`;
      }

      inner += `<div class="wa-meta"><span>${formatTime(m.created_at)}</span>${tickHtml}</div>`;

      // Emoji reactions
      const emojis = Object.values(m.reactions || {});
      if (emojis.length && !m.deleted_for_everyone) {
        inner += `<div class="wa-reactions">${emojis.map(e => `<span class="wa-react-chip">${e}</span>`).join('')}</div>`;
      }

      bubble.innerHTML = inner;

      // Full-screen lightbox on image click
      const imgEl = bubble.querySelector('.wa-img');
      if (imgEl) {
        imgEl.onclick = e => {
          e.stopPropagation();
          $('lightboxImg').src = m.media.file_url;
          $('lightboxCaption').textContent = m.content || '';
          $('lightboxModal').classList.remove('hidden');
        };
      }

      // Message action sheet (Reply, React, Copy, Delete)
      if (!m.deleted_for_everyone) {
        bubble.onclick = () => {
          selectedMsg = m;
          $('actDeleteAllBtn').classList.toggle('hidden', !isOut);
          $('msgActionModal').classList.remove('hidden');
        };
      }

      feed.appendChild(bubble);
    });

    feed.scrollTop = feed.scrollHeight;
  }

  function sendTextMessage() {
    if (!activeThread || !socket) return;
    const input = $('waMsgInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';

    socket.emit(
      'chat:send',
      { threadId: activeThread.id, content: text, replyToId: replyToMsg?.id || null },
      res => {
        if (res?.error) showToast(res.error);
      }
    );
    replyToMsg = null;
    $('waReplyBar').classList.add('hidden');
    socket.emit('chat:typing', { threadId: activeThread.id, isTyping: false });
  }

  function bindEvents() {
    // Sub-tabs: Recent Chats vs All Verified Members
    $('subTabRecent').onclick = () => {
      $('subTabRecent').classList.add('active');
      $('subTabMembers').classList.remove('active');
      $('memberSearchWrap').classList.add('hidden');
      $('recentChatsList').classList.remove('hidden');
      $('membersDirList').classList.add('hidden');
      loadRecentChats();
    };

    $('subTabMembers').onclick = () => {
      $('subTabMembers').classList.add('active');
      $('subTabRecent').classList.remove('active');
      $('memberSearchWrap').classList.remove('hidden');
      $('membersDirList').classList.remove('hidden');
      $('recentChatsList').classList.add('hidden');
      loadMembersDirectory($('memberSearchInput').value);
    };

    $('memberSearchInput').oninput = e => loadMembersDirectory(e.target.value);

    // Thread navigation & composer
    $('waBackBtn').onclick = () => {
      activeThread = null;
      switchView('chat');
      loadRecentChats();
    };

    $('waSendBtn').onclick = sendTextMessage;
    $('waMsgInput').addEventListener('keydown', e => {
      if (e.key === 'Enter') sendTextMessage();
    });

    $('waMsgInput').addEventListener('input', () => {
      if (!activeThread || !socket) return;
      socket.emit('chat:typing', { threadId: activeThread.id, isTyping: true });
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        if (activeThread) socket.emit('chat:typing', { threadId: activeThread.id, isTyping: false });
      }, 1400);
    });

    $('waCancelReplyBtn').onclick = () => {
      replyToMsg = null;
      $('waReplyBar').classList.add('hidden');
    };

    // Photo picker + Canvas compression
    $('waPhotoInput').onchange = async e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !activeThread) return;
      try {
        pendingPhotoBlob = await compressImageFile(file);
        $('photoPreviewImg').src = URL.createObjectURL(pendingPhotoBlob);
        $('photoCaptionInput').value = '';
        $('photoSendModal').classList.remove('hidden');
      } catch (err) {
        showToast(err.message);
      }
    };

    $('closePhotoSendBtn').onclick = () => {
      pendingPhotoBlob = null;
      $('photoSendModal').classList.add('hidden');
    };

    $('confirmSendPhotoBtn').onclick = async () => {
      if (!pendingPhotoBlob || !activeThread) return;
      const btn = $('confirmSendPhotoBtn');
      btn.disabled = true;
      try {
        const form = new FormData();
        form.append('photo', pendingPhotoBlob, 'photo.jpg');
        form.append('caption', $('photoCaptionInput').value.trim());
        if (replyToMsg?.id) form.append('replyToId', replyToMsg.id);
        await api.uploadChatPhoto(activeThread.id, form);
        $('photoSendModal').classList.add('hidden');
        pendingPhotoBlob = null;
        replyToMsg = null;
        $('waReplyBar').classList.add('hidden');
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    };

    // Lightbox close
    $('closeLightboxBtn').onclick = () => $('lightboxModal').classList.add('hidden');
    $('lightboxModal').onclick = e => {
      if (e.target === $('lightboxModal')) $('lightboxModal').classList.add('hidden');
    };

    // Message Action Modal (Reply, React, Copy, Delete)
    $('msgEmojiBar').querySelectorAll('button').forEach(btn => {
      btn.onclick = () => {
        if (selectedMsg && activeThread) {
          socket?.emit('chat:react', { threadId: activeThread.id, messageId: selectedMsg.id, emoji: btn.dataset.emoji });
        }
        $('msgActionModal').classList.add('hidden');
      };
    });

    $('actReplyBtn').onclick = () => {
      if (selectedMsg) {
        replyToMsg = selectedMsg;
        $('waReplyText').textContent = selectedMsg.content || '📷 Photo';
        $('waReplyBar').classList.remove('hidden');
        $('waMsgInput').focus();
      }
      $('msgActionModal').classList.add('hidden');
    };

    $('actCopyBtn').onclick = () => {
      if (selectedMsg?.content) {
        navigator.clipboard?.writeText(selectedMsg.content);
        showToast('Copied to clipboard');
      }
      $('msgActionModal').classList.add('hidden');
    };

    $('actDeleteMeBtn').onclick = () => {
      if (selectedMsg && activeThread) {
        socket?.emit('chat:delete', { threadId: activeThread.id, messageId: selectedMsg.id, scope: 'me' });
      }
      $('msgActionModal').classList.add('hidden');
    };

    $('actDeleteAllBtn').onclick = () => {
      if (selectedMsg && activeThread) {
        socket?.emit('chat:delete', { threadId: activeThread.id, messageId: selectedMsg.id, scope: 'everyone' });
      }
      $('msgActionModal').classList.add('hidden');
    };

    $('closeMsgActionBtn').onclick = () => $('msgActionModal').classList.add('hidden');

    // Safety Dropdown (Mute / Block / Report)
    $('waMenuBtn').onclick = () => $('waDropdown').classList.toggle('hidden');

    $('waMuteThreadBtn').onclick = async () => {
      if (!activeThread) return;
      const res = await api.toggleMuteThread(activeThread.id);
      activeThread.isMuted = res.isMuted;
      $('waDropdown').classList.add('hidden');
      showToast(res.isMuted ? 'Chat muted 🔕' : 'Chat unmuted 🔔');
    };

    $('waBlockUserBtn').onclick = async () => {
      if (!activeThread) return;
      if (activeThread.isBlocked) {
        await api.unblockUser(activeThread.peer.id);
        activeThread.isBlocked = false;
        showToast('Member unblocked.');
      } else {
        await api.blockUser(activeThread.peer.id);
        activeThread.isBlocked = true;
        showToast('Member blocked.');
      }
      $('waBlockedBar').classList.toggle('hidden', !activeThread.isBlocked);
      $('waComposer').classList.toggle('hidden', activeThread.isBlocked);
      $('waDropdown').classList.add('hidden');
    };

    $('waReportUserBtn').onclick = async () => {
      if (!activeThread) return;
      await api.reportUser(activeThread.peer.id, 'Reported from chat');
      activeThread.isBlocked = true;
      $('waBlockedBar').classList.remove('hidden');
      $('waComposer').classList.add('hidden');
      $('waDropdown').classList.add('hidden');
      showToast('Member reported & blocked for your safety.');
    };

    $('waDeleteUserBtn')?.addEventListener('click', async () => {
      if (!activeThread) return;
      const peerName = activeThread.peer.name || 'this user';
      const peerPhone = activeThread.peer.phone_e164 ? ` (${activeThread.peer.phone_e164})` : '';
      const ok = window.confirm(`Permanently delete ${peerName}${peerPhone}?\nUnka account aur saari chats delete ho jayengi.`);
      if (!ok) return;
      try {
        await api.deleteUserAccount(activeThread.peer.id);
        $('waDropdown').classList.add('hidden');
        activeThread = null;
        localStorage.removeItem('speakup_recent_chats_cache');
        switchView('chat');
        await loadRecentChats();
        await loadMembersDirectory($('memberSearchInput')?.value || '');
        showToast(`🗑️ ${peerName} ka account permanently delete ho gaya!`);
      } catch (err) {
        showToast(err.message);
      }
    });

    // Direct Free P2P Audio & Video Call Triggers
    $('waAudioCallBtn').onclick = () => {
      if (!activeThread || !p2pEngine) return;
      if (activeThread.isBlocked) return showToast('Unblock member before calling.');
      p2pEngine.initiateCall({ threadId: activeThread.id, peer: activeThread.peer, callType: 'audio' });
    };

    $('waVideoCallBtn').onclick = () => {
      if (!activeThread || !p2pEngine) return;
      if (activeThread.isBlocked) return showToast('Unblock member before calling.');
      p2pEngine.initiateCall({ threadId: activeThread.id, peer: activeThread.peer, callType: 'video' });
    };
  }

  return {
    bindEvents,
    connectSocket,
    loadRecentChats,
    loadMembersDirectory,
    openThreadWithPeer,
    updateUnreadBadge
  };
}
