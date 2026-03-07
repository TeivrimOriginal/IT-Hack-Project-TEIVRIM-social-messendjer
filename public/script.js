let socket, username, myId, users = [], selected = null, pc = null, localStream = null, muted = false, micDevices = [], lastMessageTime = 0, messageCount = 0, totalMessages = 0;
let chatHistory = new Map(), debugVisible = false, packetLoss = 0, bitrate = 0, jitter = 0, rtt = 0;

const login = document.getElementById('login');
const chat = document.getElementById('chat');
const usernameInput = document.getElementById('username');
const joinBtn = document.getElementById('join');
const devicesList = document.getElementById('devices-list');
const selectedSpan = document.getElementById('selected');
const messagesDiv = document.getElementById('messages');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send');
const fileBtn = document.getElementById('file');
const fileInput = document.getElementById('file-input');
const callBtn = document.getElementById('call');
const hangupBtn = document.getElementById('hangup');
const muteBtn = document.getElementById('mute');
const statusDiv = document.getElementById('status');
const localAudio = document.getElementById('local');
const remoteAudio = document.getElementById('remote');
const micSelect = document.getElementById('mic-select');
const debugToggle = document.getElementById('debug-toggle');
const debugPanel = document.getElementById('debug-panel');
const statUsers = document.getElementById('stat-users');
const statMessages = document.getElementById('stat-messages');
const statChatid = document.getElementById('stat-chatid');
const statMyid = document.getElementById('stat-myid');
const statUsername = document.getElementById('stat-username');
const statPing = document.getElementById('stat-ping');
const statLoss = document.getElementById('stat-loss');
const statBitrate = document.getElementById('stat-bitrate');
const statJitter = document.getElementById('stat-jitter');
const statConnection = document.getElementById('stat-connection');
const statRtt = document.getElementById('stat-rtt');
const debugInfo = document.getElementById('debug-info');

function updateDebugInfo() {
    const debug = {
        'мой id': myId || 'не подключен',
        'имя': username || '-',
        'собеседник': selected ? users.find(u => u.id === selected)?.username || selected.substring(0, 8) : '-',
        'id собеседника': selected ? selected.substring(0, 8) + '...' : '-',
        'пользователей': users.length,
        'сообщений': totalMessages,
        'звонок': pc ? 'активен' : 'неактивен',
        'микрофон': muted ? 'выключен' : 'включен',
        'устройства': micDevices.length,
        'время': new Date().toLocaleTimeString(),
        'память': performance?.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(2) + ' MB' : 'N/A',
        'userAgent': navigator.userAgent.substring(0, 50),
        'платформа': navigator.platform,
        'язык': navigator.language,
        'онлайн': navigator.onLine ? 'да' : 'нет'
    };
    
    debugInfo.innerHTML = Object.entries(debug).map(([k, v]) => `<div class="debug-item"><b>${k}:</b> ${v}</div>`).join('');
    
    statUsers.textContent = users.length;
    statMessages.textContent = totalMessages;
    statChatid.textContent = selected ? selected.substring(0, 8) + '...' : '-';
    statMyid.textContent = myId ? myId.substring(0, 8) + '...' : '-';
    statUsername.textContent = username || '-';
    statConnection.textContent = navigator.connection?.effectiveType || 'unknown';
    statRtt.textContent = navigator.connection?.rtt || 0 + 'ms';
}

function updateNetworkStats() {
    if (pc && pc.getStats) {
        pc.getStats().then(stats => {
            stats.forEach(report => {
                if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                    packetLoss = report.packetsLost || 0;
                    jitter = report.jitter || 0;
                    if (report.bytesReceived && report.timestamp) {
                        bitrate = report.bytesReceived / 1024;
                    }
                    rtt = report.currentRoundTripTime ? report.currentRoundTripTime * 1000 : 0;
                }
            });
            statLoss.textContent = packetLoss;
            statJitter.textContent = jitter.toFixed(2) + 'ms';
            statBitrate.textContent = bitrate.toFixed(0) + ' kbps';
            statRtt.textContent = rtt.toFixed(0) + 'ms';
        });
    }
    
    if (socket) {
        const start = Date.now();
        socket.volatile.emit('ping', start);
        socket.once('pong', (ms) => {
            statPing.textContent = (Date.now() - ms) + 'ms';
        });
    }
    
    setTimeout(updateNetworkStats, 1000);
}

debugToggle.onclick = () => {
    debugVisible = !debugVisible;
    debugPanel.style.display = debugVisible ? 'block' : 'none';
    debugToggle.textContent = debugVisible ? '🐞 скрыть консоль' : '🐞 показать консоль';
};

joinBtn.onclick = () => {
    username = usernameInput.value.trim();
    if (!username) return alert('введите имя');
    
    socket = io({ query: { username } });
    
    socket.on('connect', () => {
        myId = socket.id;
        updateDebugInfo();
        addDebugMessage('✅ подключен: ' + myId.substring(0, 8));
    });
    
    socket.on('users', (list) => {
        users = list.filter(u => u.id !== myId);
        devicesList.innerHTML = users.length ? users.map(u => 
            `<div class="device${selected === u.id ? ' selected' : ''}" onclick="selectUser('${u.id}')">${u.username}</div>`
        ).join('') : '<div class="device">нет пользователей</div>';
        updateDebugInfo();
    });
    
    socket.on('message', (msg) => {
        totalMessages++;
        addMessageToHistory(msg);
        if (shouldShowMessage(msg)) showMessage(msg);
        addDebugMessage(`💬 от ${msg.fromName}: ${msg.text.substring(0, 20)}...`);
        updateDebugInfo();
    });
    
    socket.on('file', (file) => {
        totalMessages++;
        addMessageToHistory(file);
        if (shouldShowMessage(file)) showFile(file);
        addDebugMessage(`📁 файл от ${file.fromName}: ${file.filename}`);
        updateDebugInfo();
    });
    
    socket.on('history', (data) => {
        chatHistory.set(data.targetId, data.messages);
        totalMessages += data.messages.length;
        if (selected === data.targetId) showChatHistory();
        addDebugMessage(`📜 история загружена: ${data.messages.length} сообщений`);
        updateDebugInfo();
    });
    
    socket.on('signal', (d) => {
        handleSignal(d);
        addDebugMessage(`📡 сигнал от ${d.fromName || d.from.substring(0, 8)}`);
    });
    
    socket.on('call-ended', () => {
        if (pc) { pc.close(); pc = null; }
        remoteAudio.srcObject = null;
        callBtn.style.display = 'inline';
        hangupBtn.style.display = 'none';
        statusDiv.innerHTML = '';
        addDebugMessage('🔴 звонок завершен');
    });
    
    socket.on('system', (msg) => {
        const d = document.createElement('div');
        d.className = 'message system-message';
        d.innerHTML = msg;
        messagesDiv.appendChild(d);
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
        addDebugMessage(`⚙️ система: ${msg}`);
    });
    
    socket.on('disconnect', () => {
        addDebugMessage('❌ отключен от сервера');
        updateDebugInfo();
    });
    
    login.style.display = 'none';
    chat.style.display = 'flex';
    initMic();
    updateNetworkStats();
};

function addDebugMessage(msg) {
    if (!debugVisible) return;
    const d = document.createElement('div');
    d.className = 'debug-item';
    d.innerHTML = `[${new Date().toLocaleTimeString()}] ${msg}`;
    debugPanel.appendChild(d);
    debugPanel.scrollTop = debugPanel.scrollHeight;
}

function shouldShowMessage(msg) {
    return (msg.from === selected || msg.to === selected) || (msg.from === myId && msg.to === selected);
}

function addMessageToHistory(msg) {
    const otherId = msg.from === myId ? msg.to : msg.from;
    if (!chatHistory.has(otherId)) chatHistory.set(otherId, []);
    chatHistory.get(otherId).push(msg);
}

function showChatHistory() {
    messagesDiv.innerHTML = '';
    const history = chatHistory.get(selected) || [];
    history.forEach(msg => {
        if (msg.type === 'file') showFile(msg, true);
        else showMessage(msg, true);
    });
}

function showMessage(msg) {
    const d = document.createElement('div');
    d.className = `message ${msg.from === myId ? 'my-message' : 'other-message'}`;
    d.innerHTML = `<b>${msg.fromName}:</b> ${msg.text}`;
    messagesDiv.appendChild(d);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function showFile(file) {
    const d = document.createElement('div');
    d.className = `message ${file.from === myId ? 'my-message' : 'other-message'}`;
    d.innerHTML = `<b>${file.fromName}:</b> <a href="${file.filepath}" download>📁 ${file.filename}</a>`;
    messagesDiv.appendChild(d);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

window.selectUser = (id) => {
    selected = id;
    const user = users.find(u => u.id === id);
    selectedSpan.textContent = user ? user.username : 'выбери собеседника';
    document.querySelectorAll('.device').forEach(d => d.classList.remove('selected'));
    event.target.classList.add('selected');
    messagesDiv.innerHTML = '';
    socket.emit('get-history', id);
    addDebugMessage(`👤 выбран: ${user?.username || id.substring(0, 8)}`);
    updateDebugInfo();
};

sendBtn.onclick = () => {
    const text = messageInput.value.trim();
    if (text && selected && checkRateLimit()) {
        socket.emit('message', { to: selected, text: text });
        messageInput.value = '';
        addDebugMessage(`📤 сообщение отправлено: ${text.substring(0, 20)}...`);
        updateDebugInfo();
    } else if (!selected) {
        alert('выбери пользователя');
    }
};

messageInput.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (selected) sendBtn.onclick();
        else alert('выбери пользователя');
    }
};

fileBtn.onclick = () => {
    if (!selected) return alert('выбери пользователя');
    fileInput.click();
};

fileInput.onchange = () => {
    const f = fileInput.files[0];
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) return alert('файл >50MB');
    
    const fd = new FormData();
    fd.append('file', f);
    
    fetch('/upload', { method: 'POST', body: fd })
        .then(r => r.json())
        .then(d => {
            socket.emit('file', { to: selected, name: d.originalname, filename: d.filename });
            fileInput.value = '';
            addDebugMessage(`📤 файл отправлен: ${d.originalname}`);
        });
};

muteBtn.onclick = () => {
    if (localStream) {
        muted = !muted;
        localStream.getAudioTracks()[0].enabled = !muted;
        muteBtn.textContent = muted ? '🔈' : '🔇';
        muteBtn.classList.toggle('muted', muted);
        statusDiv.innerHTML = muted ? '🔇 микрофон выключен' : '🎤 микрофон включен';
        addDebugMessage(muted ? '🔇 микрофон выключен' : '🎤 микрофон включен');
        setTimeout(() => { if (!pc) statusDiv.innerHTML = ''; }, 2000);
    }
};

micSelect.onchange = async () => {
    if (localStream) {
        localStream.getTracks().forEach(t => t.stop());
    }
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ 
            audio: { deviceId: micSelect.value } 
        });
        localAudio.srcObject = localStream;
        if (pc) {
            const sender = pc.getSenders().find(s => s.track.kind === 'audio');
            if (sender) sender.replaceTrack(localStream.getAudioTracks()[0]);
        }
        addDebugMessage(`🎤 микрофон изменен: ${micSelect.selectedOptions[0].text}`);
    } catch (e) {
        addDebugMessage(`❌ ошибка микрофона: ${e.message}`);
    }
    updateDebugInfo();
};

async function initMic() {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        micDevices = devices.filter(d => d.kind === 'audioinput');
        micSelect.innerHTML = micDevices.map(d => 
            `<option value="${d.deviceId}">${d.label || 'микрофон ' + (micDevices.indexOf(d) + 1)}</option>`
        ).join('');
        
        try {
            localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            localAudio.srcObject = localStream;
            addDebugMessage(`🎤 микрофон инициализирован: ${micDevices.length} устройств`);
        } catch (e) {
            alert('нет доступа к микрофону');
            addDebugMessage(`❌ нет микрофона: ${e.message}`);
        }
    } catch (e) {
        addDebugMessage(`❌ ошибка устройств: ${e.message}`);
    }
    updateDebugInfo();
}

function checkRateLimit() {
    const now = Date.now();
    if (now - lastMessageTime < 1000) return false;
    if (now - lastMessageTime < 10000) {
        messageCount++;
        if (messageCount > 5) return false;
    } else {
        messageCount = 1;
    }
    lastMessageTime = now;
    return true;
}

function createConnection(id) {
    if (pc) pc.close();
    pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    
    pc.onicecandidate = (e) => {
        if (e.candidate) {
            socket.emit('signal', { to: id, signal: { candidate: e.candidate } });
        }
    };
    
    pc.ontrack = (e) => {
        remoteAudio.srcObject = e.streams[0];
        statusDiv.innerHTML = '🔊 разговор';
        addDebugMessage('🔊 установлено аудио соединение');
    };
    
    pc.oniceconnectionstatechange = () => {
        addDebugMessage(`📡 ICE состояние: ${pc.iceConnectionState}`);
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
            statusDiv.innerHTML = '📡 соединение потеряно';
        }
    };
    
    return pc;
}

async function handleSignal(d) {
    if (!pc) pc = createConnection(d.from);
    
    try {
        if (d.signal.offer) {
            await pc.setRemoteDescription(new RTCSessionDescription(d.signal.offer));
            if (!localStream) {
                localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                localAudio.srcObject = localStream;
            }
            localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('signal', { to: d.from, signal: { answer } });
            callBtn.style.display = 'none';
            hangupBtn.style.display = 'inline';
            addDebugMessage('📞 ответ на звонок отправлен');
        } else if (d.signal.answer) {
            await pc.setRemoteDescription(new RTCSessionDescription(d.signal.answer));
            callBtn.style.display = 'none';
            hangupBtn.style.display = 'inline';
            addDebugMessage('📞 звонок установлен');
        } else if (d.signal.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(d.signal.candidate));
        }
    } catch (e) {
        statusDiv.innerHTML = '❌ ошибка';
        addDebugMessage(`❌ ошибка сигнала: ${e.message}`);
    }
}

callBtn.onclick = async () => {
    if (!selected) return alert('выбери пользователя');
    
    try {
        pc = createConnection(selected);
        if (!localStream) {
            localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            localAudio.srcObject = localStream;
        }
        localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
        
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('signal', { to: selected, signal: { offer } });
        statusDiv.innerHTML = '📞 звонок...';
        addDebugMessage(`📞 звонок пользователю ${users.find(u => u.id === selected)?.username || selected.substring(0, 8)}`);
    } catch (e) {
        alert('ошибка микрофона: ' + e.message);
        addDebugMessage(`❌ ошибка звонка: ${e.message}`);
    }
};

hangupBtn.onclick = () => {
    if (selected) socket.emit('call-ended', selected);
    if (pc) { pc.close(); pc = null; }
    remoteAudio.srcObject = null;
    callBtn.style.display = 'inline';
    hangupBtn.style.display = 'none';
    statusDiv.innerHTML = '';
    addDebugMessage('🔴 звонок завершен');
};

// Инициализация
setInterval(updateDebugInfo, 1000);