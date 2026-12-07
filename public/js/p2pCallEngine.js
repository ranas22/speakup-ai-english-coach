/**
 * Free Peer-to-Peer WebRTC Audio & Video Call Engine (Mobile-Hardened)
 * - Acquires mic/camera inside user click gesture (prevents mobile auto-hangup on Accept!)
 * - Queues ICE candidates until remoteDescription is set (fixes 4G/5G race conditions)
 * - Graceful video -> audio fallback if camera is unavailable
 * - Free multi-STUN configuration (zero per-minute calling cost!)
 */

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' }
  ],
  iceCandidatePoolSize: 6
};

const $ = id => document.getElementById(id);

export class P2PCallEngine {
  constructor({ socket, showToast }) {
    this.socket = socket;
    this.showToast = showToast;

    this.pc = null;
    this.localStream = null;
    this.remoteStream = null;
    this.pendingIceCandidates = [];
    this.callId = null;
    this.peer = null;
    this.callType = 'audio';
    this.facingMode = 'user';
    this.micMuted = false;
    this.camOff = false;
    this.speakerOn = true;
    this.timerId = null;
    this.startedAt = 0;
    this.ringtoneTimer = null;
    this.ringCtx = null;

    this.bindUiControls();
    this.bindSocketSignals();
  }

  playRingtone() {
    this.stopRingtone();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ringCtx = new AudioCtx();
      const beep = () => {
        if (!this.ringCtx) return;
        const osc = this.ringCtx.createOscillator();
        const gain = this.ringCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 520;
        gain.gain.value = 0.09;
        osc.connect(gain);
        gain.connect(this.ringCtx.destination);
        osc.start();
        setTimeout(() => {
          try { osc.stop(); } catch {}
        }, 400);
      };
      beep();
      this.ringtoneTimer = setInterval(beep, 1600);
    } catch {}
  }

  stopRingtone() {
    clearInterval(this.ringtoneTimer);
    this.ringtoneTimer = null;
    if (this.ringCtx) {
      this.ringCtx.close().catch(() => {});
      this.ringCtx = null;
    }
  }

  async acquireMedia(callType) {
    if (this.localStream) return true;
    try {
      const constraints = {
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: callType === 'video' ? { facingMode: this.facingMode, width: { ideal: 640 }, height: { ideal: 480 } } : false
      };
      this.localStream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      // If video camera failed/denied, fall back gracefully to audio-only instead of cutting the call!
      if (callType === 'video') {
        try {
          this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          this.callType = 'audio';
          this.showToast('Camera unavailable—continuing as Audio Call.');
        } catch (audioErr) {
          this.showToast(`Mic permission required: ${audioErr.message}`);
          return false;
        }
      } else {
        this.showToast(`Mic permission required: ${err.message}`);
        return false;
      }
    }

    if (this.callType === 'video' && this.localStream.getVideoTracks().length > 0) {
      $('p2pLocalVideo').srcObject = this.localStream;
      $('p2pLocalVideo').classList.remove('hidden');
    } else {
      $('p2pLocalVideo').classList.add('hidden');
    }
    return true;
  }

  createPeerConnection() {
    if (this.pc) {
      try { this.pc.close(); } catch {}
    }
    this.pendingIceCandidates = [];
    this.pc = new RTCPeerConnection(ICE_CONFIG);
    this.remoteStream = new MediaStream();

    const remoteVideo = $('p2pRemoteVideo');
    const remoteAudio = $('p2pRemoteAudio');
    remoteVideo.srcObject = this.remoteStream;
    remoteAudio.srcObject = this.remoteStream;

    if (this.localStream) {
      this.localStream.getTracks().forEach(track => {
        this.pc.addTrack(track, this.localStream);
      });
    }

    this.pc.ontrack = event => {
      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach(track => {
          if (!this.remoteStream.getTracks().some(t => t.id === track.id)) {
            this.remoteStream.addTrack(track);
          }
        });
      } else if (event.track) {
        if (!this.remoteStream.getTracks().some(t => t.id === event.track.id)) {
          this.remoteStream.addTrack(event.track);
        }
      }
      remoteAudio.play().catch(() => {});
      remoteVideo.play().catch(() => {});
    };

    this.pc.onicecandidate = event => {
      if (event.candidate && this.peer?.id && this.callId) {
        this.socket.emit('webrtc:ice-candidate', {
          peerId: this.peer.id,
          callId: this.callId,
          candidate: event.candidate
        });
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      const st = this.pc?.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        remoteAudio.play().catch(() => {});
        remoteVideo.play().catch(() => {});
      } else if (st === 'failed') {
        this.showToast('Network unstable—reconnecting call...');
        try { this.pc.restartIce(); } catch {}
      }
    };
  }

  async flushPendingIce() {
    if (!this.pc || !this.pc.remoteDescription) return;
    while (this.pendingIceCandidates.length > 0) {
      const cand = this.pendingIceCandidates.shift();
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {}
    }
  }

  showRingingOverlay({ peer, callType, direction }) {
    this.peer = peer;
    this.callType = callType;
    $('p2pCallOverlay').classList.remove('hidden');
    $('p2pRingingStage').classList.remove('hidden');
    $('p2pActiveStage').classList.add('hidden');

    $('p2pCallTypeBadge').textContent = callType === 'video' ? '📹 Free P2P Video Call' : '📞 Free P2P Audio Call';
    $('p2pPeerAvatar').src = peer.avatar_url || '';
    $('p2pPeerName').textContent = peer.name || 'Member';
    $('p2pPeerLevel').textContent = peer.english_level || 'Verified';
    $('p2pCallStateText').textContent = direction === 'incoming' ? 'Incoming call...' : 'Ringing...';

    $('p2pIncomingBtns').classList.toggle('hidden', direction !== 'incoming');
    $('p2pOutgoingBtns').classList.toggle('hidden', direction !== 'outgoing');
  }

  showActiveOverlay() {
    this.stopRingtone();
    $('p2pRingingStage').classList.add('hidden');
    $('p2pActiveStage').classList.remove('hidden');

    const isVideo = this.callType === 'video';
    $('p2pAudioAvatarBox').classList.toggle('hidden', isVideo);
    $('p2pToggleCamBtn').classList.toggle('hidden', !isVideo);
    $('p2pFlipCamBtn').classList.toggle('hidden', !isVideo);
    $('p2pActiveAvatar').src = this.peer?.avatar_url || '';
    $('p2pActiveName').textContent = this.peer?.name || 'Member';

    this.startedAt = Date.now();
    clearInterval(this.timerId);
    $('p2pActiveTimer').textContent = '00:00';
    this.timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - this.startedAt) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      $('p2pActiveTimer').textContent = `${mm}:${ss}`;
    }, 1000);
  }

  // Acquire mic/camera IMMEDIATELY inside caller's button tap so mobile browsers never block it on Accept!
  async initiateCall({ threadId, peer, callType = 'audio' }) {
    this.callType = callType;
    const mediaOk = await this.acquireMedia(callType);
    if (!mediaOk) return;

    this.socket.emit('call:initiate', { threadId, peerId: peer.id, callType: this.callType }, res => {
      if (res?.error) {
        this.showToast(res.error);
        this.cleanup();
        return;
      }
      this.callId = res.callId;
      this.showRingingOverlay({ peer, callType: this.callType, direction: 'outgoing' });
    });
  }

  async acceptIncomingCall() {
    this.stopRingtone();
    const ok = await this.acquireMedia(this.callType);
    if (!ok) {
      this.socket.emit('call:decline', { callId: this.callId });
      this.cleanup();
      return;
    }
    this.createPeerConnection();
    this.showActiveOverlay();
    this.socket.emit('call:accept', { callId: this.callId });
  }

  hangup() {
    if (this.callId) {
      this.socket.emit('call:end', { callId: this.callId });
    }
    this.cleanup();
  }

  cleanup() {
    this.stopRingtone();
    clearInterval(this.timerId);
    this.pendingIceCandidates = [];
    if (this.pc) {
      try { this.pc.close(); } catch {}
      this.pc = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }
    this.callId = null;
    this.micMuted = false;
    this.camOff = false;
    $('p2pMuteMicBtn').classList.remove('off');
    $('p2pMuteMicBtn').textContent = '🎤';
    $('p2pToggleCamBtn').classList.remove('off');
    $('p2pCallOverlay').classList.add('hidden');
  }

  bindSocketSignals() {
    this.socket.on('call:incoming', ({ callId, callType, caller }) => {
      this.callId = callId;
      this.showRingingOverlay({ peer: caller, callType, direction: 'incoming' });
      this.playRingtone();
    });

    this.socket.on('call:accepted', async ({ callId }) => {
      if (callId !== this.callId) return;
      try {
        if (!this.localStream) {
          const ok = await this.acquireMedia(this.callType);
          if (!ok) {
            this.hangup();
            return;
          }
        }
        this.createPeerConnection();
        this.showActiveOverlay();
        const offer = await this.pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: this.callType === 'video' });
        await this.pc.setLocalDescription(offer);
        this.socket.emit('webrtc:offer', { peerId: this.peer.id, callId, offer });
      } catch (err) {
        console.error('call:accepted WebRTC error:', err);
        this.showToast('Connection error while starting call.');
        this.hangup();
      }
    });

    this.socket.on('webrtc:offer', async ({ fromUserId, callId, offer }) => {
      if (!this.pc || callId !== this.callId) return;
      try {
        await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
        await this.flushPendingIce();
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.socket.emit('webrtc:answer', { peerId: fromUserId, callId, answer });
      } catch (err) {
        console.error('webrtc:offer error:', err);
      }
    });

    this.socket.on('webrtc:answer', async ({ callId, answer }) => {
      if (!this.pc || callId !== this.callId) return;
      try {
        await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
        await this.flushPendingIce();
      } catch (err) {
        console.error('webrtc:answer error:', err);
      }
    });

    this.socket.on('webrtc:ice-candidate', async ({ callId, candidate }) => {
      if (!this.pc || callId !== this.callId || !candidate) return;
      if (!this.pc.remoteDescription) {
        this.pendingIceCandidates.push(candidate);
        return;
      }
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    });

    this.socket.on('call:declined', () => {
      this.showToast('Call declined.');
      this.cleanup();
    });

    this.socket.on('call:missed', () => {
      this.showToast('No answer — missed call.');
      this.cleanup();
    });

    this.socket.on('call:ended', () => {
      this.showToast('Call ended.');
      this.cleanup();
    });
  }

  bindUiControls() {
    $('p2pAcceptBtn').onclick = () => this.acceptIncomingCall();
    $('p2pDeclineBtn').onclick = () => {
      this.socket.emit('call:decline', { callId: this.callId });
      this.cleanup();
    };
    $('p2pCancelBtn').onclick = () => this.hangup();
    $('p2pHangupBtn').onclick = () => this.hangup();

    $('p2pMuteMicBtn').onclick = () => {
      this.micMuted = !this.micMuted;
      this.localStream?.getAudioTracks().forEach(t => (t.enabled = !this.micMuted));
      $('p2pMuteMicBtn').classList.toggle('off', this.micMuted);
      $('p2pMuteMicBtn').textContent = this.micMuted ? '🔇' : '🎤';
    };

    $('p2pToggleCamBtn').onclick = () => {
      this.camOff = !this.camOff;
      this.localStream?.getVideoTracks().forEach(t => (t.enabled = !this.camOff));
      $('p2pToggleCamBtn').classList.toggle('off', this.camOff);
    };

    $('p2pFlipCamBtn').onclick = async () => {
      if (this.callType !== 'video' || !this.pc) return;
      this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: this.facingMode },
          audio: false
        });
        const newTrack = newStream.getVideoTracks()[0];
        const sender = this.pc.getSenders().find(s => s.track && s.track.kind === 'video');
        if (sender && newTrack) {
          await sender.replaceTrack(newTrack);
          this.localStream?.getVideoTracks().forEach(t => t.stop());
          $('p2pLocalVideo').srcObject = newStream;
        }
      } catch {
        this.showToast('Could not switch camera on this device.');
      }
    };

    $('p2pSpeakerBtn').onclick = () => {
      this.speakerOn = !this.speakerOn;
      $('p2pRemoteAudio').muted = !this.speakerOn;
      $('p2pRemoteVideo').muted = !this.speakerOn;
      $('p2pSpeakerBtn').classList.toggle('off', !this.speakerOn);
      $('p2pSpeakerBtn').textContent = this.speakerOn ? '🔊' : '🔈';
    };
  }
}
