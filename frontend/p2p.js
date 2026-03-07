let lastMessage = ''; // Для отслеживания повторяющихся сообщений
let lastMessageTime = 0;
const MESSAGE_COOLDOWN = 1000; // 1 секунда между сообщениями
let messageCount = 0;
let messageResetTimer = null;
let socket;
let currentUser = '';
let devices = new Map();
let peerConnections = new Map();
let dataChannels = new Map();
let selectedDevice = null;
let localStream = null;
let activeCall = null;

const configuration = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('join-btn').onclick = joinNetwork;
    document.getElementById('scan-btn').onclick = () => updateDevicesList();
    document.getElementById('back-to-devices').onclick = closeChat;
    document.getElementById('send-message').onclick = sendMessage;
    document.getElementById('file-btn').onclick = () => {
        document.getElementById('file-input-area').style.display = 'block';
    };
    document.getElementById('send-file').onclick = sendFile;
    document.getElementById('call-btn').onclick = () => startCall('audio');
    document.getElementById('video-call-btn').onclick = () => startCall('video');
    document.getElementById('hangup-btn').onclick = hangUp;

    document.getElementById('message-input').onkeypress = (e) => {
        if (e.key === 'Enter') sendMessage();
    };
});

function joinNetwork() {
    const username = document.getElementById('username').value.trim();
    if (!username) {
        alert('Введите имя');
        return;
    }
    
    currentUser = username;
    document.getElementById('connection-status').textContent = 'Подключение...';
    
    socket = io();
    
    socket.on('connect', () => {
        socket.emit('register-device', {
            deviceName: `${username}'s device`,
            username: username
        });
        
        document.getElementById('login-screen').style.display = 'none';
        document.getElementById('main-screen').style.display = 'flex';
        document.getElementById('current-user').textContent = username;
        document.getElementById('connection-status').textContent = '';
    });

socket.on('spam-warning', (message) => {
    alert(message);
    // Можно также добавить визуальное предупреждение
    const statusDiv = document.getElementById('connection-status');
    if (statusDiv) {
        statusDiv.textContent = message;
        statusDiv.style.color = 'red';
        setTimeout(() => {
            statusDiv.textContent = '';
        }, 5000);
    }
});    

    socket.on('all-devices', (devicesList) => {
        devices.clear();
        devicesList.forEach(device => {
            if (device.id !== socket.id) {
                devices.set(device.id, device);
                createPeerConnection(device.id);
            }
        });
        updateDevicesList();
    });
    
    socket.on('device-joined', (device) => {
        if (device.id !== socket.id) {
            devices.set(device.id, device);
            createPeerConnection(device.id);
            updateDevicesList();
        }
    });
    
    socket.on('device-left', (deviceId) => {
        if (peerConnections.has(deviceId)) {
            peerConnections.get(deviceId).close();
            peerConnections.delete(deviceId);
        }
        if (dataChannels.has(deviceId)) {
            dataChannels.delete(deviceId);
        }
        devices.delete(deviceId);
        updateDevicesList();
        
        if (selectedDevice && selectedDevice.id === deviceId) {
            closeChat();
        }
    });
    
    socket.on('signal', async ({ signal, fromId }) => {
        let peerConnection = peerConnections.get(fromId);
        
        if (!peerConnection) {
            peerConnection = createPeerConnection(fromId);
        }
        
        try {
            if (signal.type === 'offer') {
                await peerConnection.setRemoteDescription(new RTCSessionDescription(signal));
                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);
                socket.emit('signal', {
                    targetId: fromId,
                    signal: answer
                });
            } else if (signal.type === 'answer') {
                await peerConnection.setRemoteDescription(new RTCSessionDescription(signal));
            } else if (signal.candidate) {
                await peerConnection.addIceCandidate(new RTCIceCandidate(signal));
            }
        } catch (err) {
            console.error('Signal error:', err);
        }
    });
}

function createPeerConnection(peerId) {
    const peerConnection = new RTCPeerConnection(configuration);
    
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('signal', {
                targetId: peerId,
                signal: event.candidate
            });
        }
    };
    
    const dataChannel = peerConnection.createDataChannel('chat');
    setupDataChannel(dataChannel, peerId);
    
    peerConnection.ondatachannel = (event) => {
        setupDataChannel(event.channel, peerId);
    };
    
    peerConnection.ontrack = (event) => {
        if (activeCall && activeCall.peerId === peerId) {
            const remoteVideo = document.getElementById('remote-video');
            if (remoteVideo) {
                remoteVideo.srcObject = event.streams[0];
                document.getElementById('video-container').style.display = 'flex';
            }
        }
    };
    
    peerConnections.set(peerId, peerConnection);
    
    peerConnection.createOffer()
        .then(offer => peerConnection.setLocalDescription(offer))
        .then(() => {
            socket.emit('signal', {
                targetId: peerId,
                signal: peerConnection.localDescription
            });
        })
        .catch(err => console.error('Offer error:', err));
    
    return peerConnection;
}

function setupDataChannel(dataChannel, peerId) {
    dataChannels.set(peerId, dataChannel);
    
    dataChannel.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            const device = devices.get(peerId);
            
            if (selectedDevice && selectedDevice.id === peerId) {
                if (data.type === 'message') {
                    displayMessage(data.text, device?.username || 'unknown', false);
                } else if (data.type === 'file') {
                    receiveFile(data, device?.username || 'unknown');
                }
            }
        } catch (err) {
            console.error('Message error:', err);
        }
    };
    
    dataChannel.onopen = () => {
        console.log('Data channel opened with', peerId);
        updateDevicesList();
    };
    
    dataChannel.onclose = () => {
        console.log('Data channel closed with', peerId);
        dataChannels.delete(peerId);
        updateDevicesList();
    };
}

function updateDevicesList() {
    const container = document.getElementById('devices-list');
    const countSpan = document.getElementById('devices-count');
    
    if (!container || !countSpan) return;
    
    countSpan.textContent = devices.size;
    
    if (devices.size === 0) {
        container.innerHTML = '<div class="no-devices">🔍 Поиск устройств...</div>';
        return;
    }
    
    container.innerHTML = '';
    devices.forEach(device => {
        const div = document.createElement('div');
        div.className = `device-item ${selectedDevice && selectedDevice.id === device.id ? 'selected' : ''}`;
        
        const status = dataChannels.has(device.id) && dataChannels.get(device.id).readyState === 'open' ? '🟢' : '🟡';
        
        div.innerHTML = `
            <div class="device-name">
                <span>${status}</span>
                <span>${device.name}</span>
            </div>
            <div class="device-details">${device.username}</div>
        `;
        div.onclick = () => selectDevice(device);
        container.appendChild(div);
    });
}

function selectDevice(device) {
    selectedDevice = device;
    updateDevicesList();
    
    document.getElementById('chat-panel').style.display = 'flex';
    document.getElementById('chat-with').textContent = `Чат с: ${device.name}`;
    document.getElementById('messages').innerHTML = '';
}

function sendMessage() {
    const input = document.getElementById('message-input');
    const text = input.value.trim();
    
    if (!text || !selectedDevice) return;
    
    // Защита от спама на клиенте
    const now = Date.now();
    if (now - lastMessageTime < MESSAGE_COOLDOWN) {
        alert('⚠️ Слишком часто! Подождите секунду');
        return;
    }
    
    // Ограничение на длину сообщения
    if (text.length > 1000) {
        alert('⚠️ Сообщение слишком длинное (макс. 1000 символов)');
        return;
    }
    
    // Защита от капс-спама
    if (text.length > 20) {
        const upperCaseRatio = (text.match(/[А-ЯA-Z]/g) || []).length / text.length;
        if (upperCaseRatio > 0.7) {
            alert('⚠️ Слишком много заглавных букв');
            return;
        }
    }
    
    // Защита от повторяющихся сообщений
    if (text === lastMessage && now - lastMessageTime < 5000) {
        alert('⚠️ Не отправляйте одинаковые сообщения');
        return;
    }
    
    const dataChannel = dataChannels.get(selectedDevice.id);
    if (!dataChannel || dataChannel.readyState !== 'open') {
        alert('⚠️ Соединение устанавливается, подождите...');
        return;
    }
    
    try {
        dataChannel.send(JSON.stringify({
            type: 'message',
            text: text
        }));
        
        displayMessage(text, 'Вы', true);
        input.value = '';
        
        // Обновляем время последнего сообщения
        lastMessageTime = now;
        lastMessage = text;
        
        // Счетчик сообщений для дополнительной защиты
        messageCount++;
        if (messageCount > 20) {
            if (messageResetTimer) clearTimeout(messageResetTimer);
            messageResetTimer = setTimeout(() => {
                messageCount = 0;
            }, 60000); // Сброс счетчика через минуту
        }
        
    } catch (err) {
        console.error('Send error:', err);
        alert('Ошибка отправки');
    }
}
function sendFile() {
    const file = document.getElementById('file-input').files[0];
    if (!file || !selectedDevice) return;
    
    // Проверка размера файла на клиенте
    const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
    if (file.size > MAX_FILE_SIZE) {
        alert('⚠️ Файл слишком большой (макс. 50MB)');
        return;
    }
    
    // Проверка расширения файла
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.pdf', '.txt', '.doc', '.docx', '.mp3', '.mp4'];
    const ext = '.' + file.name.split('.').pop().toLowerCase();
    if (!allowedExtensions.includes(ext)) {
        alert('⚠️ Этот тип файла не разрешен');
        return;
    }
    
    const dataChannel = dataChannels.get(selectedDevice.id);
    if (!dataChannel || dataChannel.readyState !== 'open') {
        alert('⚠️ Соединение не установлено');
        return;
    }
    
    // Защита от слишком частой отправки файлов
    const now = Date.now();
    if (now - lastMessageTime < 3000) { // 3 секунды между файлами
        alert('⚠️ Подождите перед отправкой следующего файла');
        return;
    }
    
    const reader = new FileReader();
    reader.onload = () => {
        try {
            dataChannel.send(JSON.stringify({
                type: 'file',
                name: file.name,
                data: reader.result
            }));
            
            displayFileMessage(file.name, 'Вы', true);
            document.getElementById('file-input-area').style.display = 'none';
            document.getElementById('file-input').value = '';
            
            lastMessageTime = now;
            
        } catch (err) {
            console.error('File send error:', err);
            alert('Ошибка отправки файла');
        }
    };
    reader.readAsDataURL(file);
}
function receiveFile(data, senderName) {
    try {
        const link = document.createElement('a');
        link.href = data.data;
        link.download = data.name;
        link.click();
        
        displayFileMessage(data.name, senderName, false);
    } catch (err) {
        console.error('File receive error:', err);
    }
}

async function startCall(type) {
    if (!selectedDevice) return;
    
    try {
        localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: type === 'video'
        });
        
        const localVideo = document.getElementById('local-video');
        if (localVideo) {
            localVideo.srcObject = localStream;
        }
        
        const peerConnection = peerConnections.get(selectedDevice.id);
        if (!peerConnection) {
            alert('Соединение не установлено');
            return;
        }
        
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });
        
        activeCall = { peerId: selectedDevice.id, type };
        
        document.getElementById('call-btn').style.display = 'none';
        document.getElementById('video-call-btn').style.display = 'none';
        document.getElementById('hangup-btn').style.display = 'inline';
        document.getElementById('call-status').textContent = '🔴 Звонок...';
        
    } catch (err) {
        console.error('Call error:', err);
        alert('Ошибка доступа к камере/микрофону');
    }
}

function hangUp() {
    if (activeCall && localStream) {
        localStream.getTracks().forEach(track => {
            track.stop();
            if (track.kind === 'video') {
                const localVideo = document.getElementById('local-video');
                if (localVideo) localVideo.srcObject = null;
            }
        });
        localStream = null;
        
        const remoteVideo = document.getElementById('remote-video');
        if (remoteVideo) remoteVideo.srcObject = null;
        
        document.getElementById('video-container').style.display = 'none';
        document.getElementById('call-btn').style.display = 'inline';
        document.getElementById('video-call-btn').style.display = 'inline';
        document.getElementById('hangup-btn').style.display = 'none';
        document.getElementById('call-status').textContent = '';
        
        activeCall = null;
    }
}

function closeChat() {
    hangUp();
    selectedDevice = null;
    document.getElementById('chat-panel').style.display = 'none';
    updateDevicesList();
}

function displayMessage(text, sender, isSent) {
    const messagesDiv = document.getElementById('messages');
    if (!messagesDiv) return;
    
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${isSent ? 'sent' : 'received'}`;
    
    const senderSpan = document.createElement('div');
    senderSpan.className = 'sender';
    senderSpan.textContent = sender;
    
    const textDiv = document.createElement('div');
    textDiv.textContent = text;
    
    msgDiv.appendChild(senderSpan);
    msgDiv.appendChild(textDiv);
    messagesDiv.appendChild(msgDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function displayFileMessage(filename, sender, isSent) {
    const messagesDiv = document.getElementById('messages');
    if (!messagesDiv) return;
    
    const msgDiv = document.createElement('div');
    msgDiv.className = `message file-message ${isSent ? 'sent' : 'received'}`;
    
    const senderSpan = document.createElement('div');
    senderSpan.className = 'sender';
    senderSpan.textContent = sender;
    
    const fileSpan = document.createElement('span');
    fileSpan.textContent = `📁 ${filename}`;
    
    msgDiv.appendChild(senderSpan);
    msgDiv.appendChild(fileSpan);
    messagesDiv.appendChild(msgDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}