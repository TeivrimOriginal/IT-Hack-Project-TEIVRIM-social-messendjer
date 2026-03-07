
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const multer = require('multer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const app = express();
const server = http.createServer(app);
const io = socketIo(server);
const upload = multer({ dest: 'uploads/', limits: { fileSize: 50 * 1024 * 1024 } });
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));
const users = new Map();
const messageRate = new Map();
const callRate = new Map();
app.post('/upload', upload.single('file'), (req, res) => {
    const ext = path.extname(req.file.originalname).toLowerCase();
    const allowed = ['.jpg','.jpeg','.png','.gif','.mp4','.mp3','.pdf','.doc','.docx','.txt','.zip'];
    if (!allowed.includes(ext)) return fs.unlinkSync(req.file.path), res.status(400).json({ error: 'формат не поддерживается' });
    const newName = crypto.randomBytes(16).toString('hex') + ext;
    fs.renameSync(req.file.path, 'uploads/' + newName);
    res.json({ filename: newName, originalname: req.file.originalname });
});
function getLocalIP() {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) for (const net of nets[name]) if (net.family === 'IPv4' && !net.internal && net.address.startsWith('192.168.')) return net.address;
    return '127.0.0.1';
}
io.on('connection', (socket) => {
    const username = socket.handshake.query.username;
    if (!username || username.length > 20) return socket.disconnect();
    console.log(`✅ ${username}`);
    users.set(socket.id, { id: socket.id, username });
    io.emit('users', Array.from(users.values()));
    socket.on('message', (text) => {
        if (!text || text.length > 500) return;
        const now = Date.now();
        const userMsgs = messageRate.get(socket.id) || [];
        const recent = userMsgs.filter(t => now - t < 10000);
        if (recent.length > 5) return socket.emit('system', '⏳ спам-блок (10сек)');
        recent.push(now);
        messageRate.set(socket.id, recent);
        io.emit('message', { from: socket.id, fromName: username, text: text.substring(0,500) });
    });
    socket.on('file', (fileData) => {
        if (!fileData.name || !fileData.filename) return;
        io.emit('file', { from: socket.id, fromName: username, filename: fileData.name.substring(0,100), filepath: `/uploads/${fileData.filename}` });
    });
    socket.on('signal', (data) => {
        if (!users.has(data.to)) return;
        socket.to(data.to).emit('signal', { from: socket.id, fromName: username, signal: data.signal });
    });
    socket.on('call-ended', (targetId) => {
        if (users.has(targetId)) socket.to(targetId).emit('call-ended');
    });
    socket.on('disconnect', () => {
        users.delete(socket.id);
        messageRate.delete(socket.id);
        callRate.delete(socket.id);
        io.emit('users', Array.from(users.values()));
        console.log(`❌ ${username}`);
    });
});
const PORT = 3000;
const localIP = getLocalIP();
server.listen(PORT, '0.0.0.0', () => {
    console.log('\n===================');
    console.log('🚀 ЧАТ');
    console.log('===================');
    console.log(`📱 http://${localIP}:${PORT}`);
    console.log(`📱 http://localhost:${PORT}`);
    console.log('===================\n');
});