const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const multer = require('multer');
const fs = require('fs');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);
const upload = multer({ dest: 'uploads/' });

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

const users = new Map();

app.post('/upload', upload.single('file'), (req, res) => {
    res.json({ 
        filename: req.file.filename,
        originalname: req.file.originalname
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

io.on('connection', (socket) => {
    const username = socket.handshake.query.username;
    if (!username) return;
    
    console.log(`✅ ${username} подключился`);
    
    users.set(socket.id, { id: socket.id, username });
    io.emit('users', Array.from(users.values()));
    
    socket.on('message', (text) => {
        io.emit('message', {
            from: socket.id,
            fromName: username,
            text: text,
            time: new Date().toLocaleTimeString()
        });
    });
    
    socket.on('file', (fileData) => {
        io.emit('file', {
            from: socket.id,
            fromName: username,
            filename: fileData.name,
            filepath: `/uploads/${fileData.filename}`,
            time: new Date().toLocaleTimeString()
        });
    });
    
    socket.on('signal', (data) => {
        socket.to(data.to).emit('signal', {
            from: socket.id,
            fromName: username,
            signal: data.signal
        });
    });
    
    socket.on('call-ended', (targetId) => {
        socket.to(targetId).emit('call-ended');
    });
    
    socket.on('disconnect', () => {
        users.delete(socket.id);
        io.emit('users', Array.from(users.values()));
        console.log(`❌ ${username} отключился`);
    });
});

const PORT = 3000;
const localIP = getLocalIP();

server.listen(PORT, '0.0.0.0', () => {
    console.log('\n' + '='.repeat(50));
    console.log('🚀 ЧАТ ЗАПУЩЕН');
    console.log('='.repeat(50));
    console.log(`📱 http://${localIP}:${PORT}`);
    console.log(`📱 http://localhost:${PORT}`);
    console.log('='.repeat(50) + '\n');
});