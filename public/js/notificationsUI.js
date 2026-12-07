import { api } from './api.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createNotificationsController({ showToast, speakText, onStatsUpdated, onStartQuickSpeaking }) {
  const $ = id => document.getElementById(id);

  async function registerPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast('Browser Push not supported here—in-app hourly cards will still work!');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('Notification permission denied. You can still practice hourly cards inside the app.');
        return;
      }

      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      const { publicKey } = await api.getVapidKey();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }

      await api.subscribePush(sub.toJSON());
      showToast('Hourly Push Notifications enabled! 🔔');
      await loadNotificationScreen();
    } catch (err) {
      showToast(`Push setup note: ${err.message}`);
    }
  }

  async function loadNotificationScreen() {
    try {
      const { preferences, logs } = await api.getNotificationPrefs();
      $('notifEnabledToggle').checked = Boolean(preferences.enabled);
      $('notifDndToggle').checked = Boolean(preferences.quiet_dnd_enabled);
      $('notifStartHour').value = preferences.active_start_hour ?? 9;
      $('notifEndHour').value = preferences.active_end_hour ?? 22;
      $('notifMaxPerDay').value = preferences.max_per_day ?? 10;
      $('notifTimezone').value = preferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

      const statusEl = $('pushStatusBadge');
      if (preferences.hasPushSubscription && Notification.permission === 'granted') {
        statusEl.textContent = '✅ Push Active';
        statusEl.className = 'status-chip ok';
      } else {
        statusEl.textContent = '🔕 Push Off (In-App Active)';
        statusEl.className = 'status-chip warn';
      }

      renderNotificationFeed(logs || []);
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderNotificationFeed(logs) {
    const list = $('hourlyFeedList');
    if (!logs.length) {
      list.innerHTML = `<div class="empty-card">No hourly micro-challenges yet. Click any test button above to try one instantly!</div>`;
      return;
    }

    const typeLabels = {
      speaking_prompt: '🎙️ 1-Min Prompt',
      mistake_fix: '🛠️ Mistake Fix',
      word_of_hour: '✨ Phrase of Hour',
      mini_quiz: '🧠 Mini Quiz'
    };

    list.innerHTML = '';
    logs.forEach(log => {
      const card = document.createElement('div');
      card.className = `micro-card ${log.completed_at ? 'completed' : ''}`;
      card.innerHTML = `
        <div class="micro-card-top">
          <span class="tag">${typeLabels[log.notification_type] || 'Micro-Practice'}</span>
          <span class="muted">${log.completed_at ? '✅ Done' : 'Tap to open →'}</span>
        </div>
        <h4>${escapeHtml(log.title)}</h4>
        <p class="muted">${escapeHtml(log.body)}</p>
      `;
      card.onclick = () => openMicroChallengeModal(log);
      list.appendChild(card);
    });
  }

  function openMicroChallengeModal(log) {
    const modal = $('microModal');
    const body = $('microModalBody');
    const p = log.payload || {};

    let quizHtml = '';
    if (log.notification_type === 'mini_quiz' && Array.isArray(p.quizOptions) && p.quizOptions.length) {
      quizHtml = `
        <div class="quiz-options" id="microQuizOptions">
          ${p.quizOptions
            .map(
              (opt, idx) => `
            <button class="quiz-opt" data-idx="${idx}">${escapeHtml(opt)}</button>
          `
            )
            .join('')}
        </div>
        <div id="microQuizResult" class="quiz-result hidden"></div>
      `;
    }

    body.innerHTML = `
      <div class="tag" style="margin-bottom:6px;">${escapeHtml(log.notification_type.replace(/_/g, ' ').toUpperCase())}</div>
      <h3 style="margin-bottom:10px;">${escapeHtml(log.title)}</h3>
      <p class="micro-prompt-text">${escapeHtml(p.challengePrompt || log.body)}</p>

      ${quizHtml}

      ${p.example ? `
        <div class="micro-example">
          <div class="correction-label">Example / Natural Answer</div>
          <p>${escapeHtml(p.example)}</p>
          <button id="microListenBtn" class="audio-chip" style="margin-top:8px;">🔊 Listen Pronunciation</button>
        </div>
      ` : ''}

      ${p.quickTip ? `<p class="hinglish-tip" style="margin-top:10px;">💡 ${escapeHtml(p.quickTip)}</p>` : ''}

      <div class="modal-actions" style="margin-top:16px;gap:8px;">
        ${log.notification_type === 'speaking_prompt' ? `<button id="microPracticeVoiceBtn" class="btn-secondary">🎙️ Answer Aloud</button>` : ''}
        <button id="microCompleteBtn" class="btn-primary">${log.completed_at ? '✅ Completed' : '✓ Mark Completed'}</button>
      </div>
    `;

    modal.classList.remove('hidden');

    const listenBtn = $('microListenBtn');
    if (listenBtn && p.example) {
      listenBtn.onclick = () => speakText(p.example, listenBtn);
    }

    const voiceBtn = $('microPracticeVoiceBtn');
    if (voiceBtn) {
      voiceBtn.onclick = () => {
        modal.classList.add('hidden');
        onStartQuickSpeaking?.(p.challengePrompt || log.body);
      };
    }

    // Interactive Mini Quiz handler
    const quizContainer = $('microQuizOptions');
    if (quizContainer) {
      quizContainer.querySelectorAll('.quiz-opt').forEach(btn => {
        btn.onclick = async () => {
          const chosen = Number(btn.dataset.idx);
          const correct = Number(p.correctOptionIndex ?? 0);
          quizContainer.querySelectorAll('.quiz-opt').forEach((b, i) => {
            b.disabled = true;
            if (i === correct) b.classList.add('correct');
            else if (i === chosen && chosen !== correct) b.classList.add('wrong');
          });
          const resEl = $('microQuizResult');
          resEl.classList.remove('hidden');
          resEl.textContent =
            chosen === correct
              ? '🎉 Spot on! Great grammar instinct.'
              : `Not quite! Correct option is #${correct + 1}.`;
          await api.completeNotification(log.id);
          onStatsUpdated?.();
          loadNotificationScreen();
        };
      });
    }

    $('microCompleteBtn').onclick = async () => {
      try {
        await api.completeNotification(log.id);
        modal.classList.add('hidden');
        showToast('Micro-practice completed! Streak updated 🔥');
        onStatsUpdated?.();
        loadNotificationScreen();
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  async function handleDeepLinkOnLoad() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'micro' && params.get('id')) {
      try {
        const { notification } = await api.getNotificationLog(params.get('id'));
        if (notification) openMicroChallengeModal(notification);
        window.history.replaceState({}, '', '/');
      } catch {}
    }
  }

  function bindEvents() {
    $('enablePushBtn').addEventListener('click', registerPush);

    $('saveNotifPrefsBtn').addEventListener('click', async () => {
      try {
        await api.updateNotificationPrefs({
          enabled: $('notifEnabledToggle').checked,
          quiet_dnd_enabled: $('notifDndToggle').checked,
          active_start_hour: Number($('notifStartHour').value),
          active_end_hour: Number($('notifEndHour').value),
          max_per_day: Number($('notifMaxPerDay').value),
          timezone: $('notifTimezone').value.trim() || 'Asia/Kolkata'
        });
        showToast('Hourly notification schedule saved! ✅');
        await loadNotificationScreen();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.querySelectorAll('[data-test-notif]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const type = btn.dataset.testNotif || null;
        btn.disabled = true;
        try {
          const { notification } = await api.testSendNotification(type);
          showToast(`Hourly alert triggered: ${notification.title}`);
          await loadNotificationScreen();
          openMicroChallengeModal(notification);
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    });

    $('closeMicroModalBtn').addEventListener('click', () => $('microModal').classList.add('hidden'));
    $('microModal').addEventListener('click', e => {
      if (e.target === $('microModal')) $('microModal').classList.add('hidden');
    });
  }

  async function autoSyncPushIfGranted() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const chatBanner = $('chatPushPrompt');
    if (Notification.permission === 'granted') {
      chatBanner?.classList.add('hidden');
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        const { publicKey } = await api.getVapidKey();
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          await api.subscribePush(existing.toJSON()).catch(async () => {
            // Re-subscribe if server VAPID key rotated
            await existing.unsubscribe().catch(() => {});
            const fresh = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(publicKey)
            });
            await api.subscribePush(fresh.toJSON());
          });
        } else {
          const fresh = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey)
          });
          await api.subscribePush(fresh.toJSON());
        }
      } catch {}
    } else if (Notification.permission === 'default') {
      chatBanner?.classList.remove('hidden');
    }
  }

  return {
    bindEvents,
    registerPush,
    autoSyncPushIfGranted,
    loadNotificationScreen,
    handleDeepLinkOnLoad
  };
}
