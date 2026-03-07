const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});
const upload = multer({ dest: 'uploads/' });

if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}

app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

const users = new Map();
const messages = [];

const messageLimits = new Map(); // Для отслеживания сообщений пользователей
const SPAM_CONFIG = {
    MAX_MESSAGES: 10, // Максимальное сообщений за период
    TIME_WINDOW: 5000, // Период в миллисекундах (5 секунд)
    BLOCK_DURATION: 60000 // Время блокировки в миллисекундах (1 минута)
};
const blockedUsers = new Map();

app.post('/upload', upload.single('file'), (req, res) => {
  res.json({ 
    filename: req.file.filename,
    originalname: req.file.originalname,
    size: req.file.size
  });
});

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name in interfaces) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

io.use((socket, next) => {
  const username = socket.handshake.auth.username;
  const deviceType = socket.handshake.auth.deviceType;
  
  if (!username) {
    return next(new Error('No username'));
  }
  
  socket.username = username;
  socket.deviceType = deviceType || 'pc';
  next();
});

io.on('connection', (socket) => {
  console.log(`✅ ${socket.username} (${socket.deviceType}) подключился`);
  
  users.set(socket.id, {
    id: socket.id,
    username: socket.username,
    deviceType: socket.deviceType
  });
  
  socket.emit('message-history', messages);
  io.emit('users-update', Array.from(users.values()));
  
 socket.on('send-message', (text) => {
    // Проверка на блокировку
    if (blockedUsers.has(socket.username)) {
        const blockExpiry = blockedUsers.get(socket.username);
        if (Date.now() < blockExpiry) {
            socket.emit('spam-warning', 'Вы заблокированы за спам. Подождите ' + 
                Math.ceil((blockExpiry - Date.now()) / 1000) + ' секунд');
            return;
        } else {
            blockedUsers.delete(socket.username);
        }
    }

    // Проверка на спам
    const now = Date.now();
    if (!messageLimits.has(socket.username)) {
        messageLimits.set(socket.username, []);
    }
    
    const userMessages = messageLimits.get(socket.username);
    const recentMessages = userMessages.filter(time => now - time < SPAM_CONFIG.TIME_WINDOW);
    
    if (recentMessages.length >= SPAM_CONFIG.MAX_MESSAGES) {
        // Блокируем пользователя
        blockedUsers.set(socket.username, now + SPAM_CONFIG.BLOCK_DURATION);
        messageLimits.delete(socket.username);
        socket.emit('spam-warning', '⚠️ Обнаружен спам! Вы заблокированы на 1 минуту');
        
        // Логируем спам
        console.log(`🚫 Пользователь ${socket.username} заблокирован за спам`);
        return;
    }
    
    // Добавляем текущее сообщение
    recentMessages.push(now);
    messageLimits.set(socket.username, recentMessages);
    
    // Проверка на пустое сообщение
    if (!text || text.trim().length === 0) {
        return;
    }
    
    // Проверка на длину сообщения
    if (text.length > 1000) {
        socket.emit('spam-warning', 'Сообщение слишком длинное (макс. 1000 символов)');
        return;
    }
    
    // Проверка на повторяющиеся символы (капс-спам)
    if (text.length > 20) {
        const repeatPattern = /(.)\1{9,}/; // 10+ повторений одного символа
        if (repeatPattern.test(text)) {
            socket.emit('spam-warning', 'Слишком много повторяющихся символов');
            return;
        }
    }

    const message = {
        id: Date.now() + Math.random(),
        username: socket.username,
        text: text.substring(0, 1000), // Обрезаем до лимита
        time: new Date().toISOString(),
        type: 'text'
    };
    
    messages.push(message);
    if (messages.length > 50) messages.shift();
    
    io.emit('new-message', message);
});
  
 socket.on('file-share', (fileData) => {
    // Проверка на блокировку (такая же как для сообщений)
    if (blockedUsers.has(socket.username)) {
        const blockExpiry = blockedUsers.get(socket.username);
        if (Date.now() < blockExpiry) {
            socket.emit('spam-warning', 'Вы заблокированы за спам');
            return;
        } else {
            blockedUsers.delete(socket.username);
        }
    }
    
    // Проверка размера файла (макс 50MB)
    const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
    if (fileData.size > MAX_FILE_SIZE) {
        socket.emit('spam-warning', 'Файл слишком большой (макс. 50MB)');
        return;
    }
    
    // Проверка типа файла (опционально)
    const allowedExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.pdf', '.txt', '.doc', '.docx', '.mp4', '.mp3'];
    const ext = path.extname(fileData.name).toLowerCase();
    if (!allowedExtensions.includes(ext) && allowedExtensions.length > 0) {
        socket.emit('spam-warning', 'Тип файла не разрешен');
        return;
    }

    const message = {
        id: Date.now() + Math.random(),
        username: socket.username,
        filename: fileData.name,
        filesize: fileData.size,
        filepath: `/uploads/${fileData.filename}`,
        time: new Date().toISOString(),
        type: 'file'
    };
    
    messages.push(message);
    if (messages.length > 50) messages.shift();
    
    io.emit('new-file', message);
});
  
  socket.on('signal', (data) => {
    socket.to(data.targetId).emit('signal', {
      signal: data.signal,
      fromId: socket.id,
      fromName: socket.username
    });
  });
  
  socket.on('call-ended', (targetId) => {
    socket.to(targetId).emit('call-ended');
  });
  
  socket.on('disconnect', () => {
    users.delete(socket.id);
    io.emit('users-update', Array.from(users.values()));
    console.log(`❌ ${socket.username} отключился`);
  });
});

const PORT = 3000;
const localIP = getLocalIP();

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n' + '='.repeat(50));
  console.log('🚀 ЛОКАЛЬНЫЙ ЧАТ ЗАПУЩЕН');
  console.log('='.repeat(50));
  console.log(`📱 Локальный: http://localhost:${PORT}`);
  console.log(`🌐 В сети: http://${localIP}:${PORT}`);
  console.log('='.repeat(50) + '\n');
});