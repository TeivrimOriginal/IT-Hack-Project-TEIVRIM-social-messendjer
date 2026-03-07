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
    res.json({ filename: req.file.filename, originalname: req.file.originalname });
});

function getLocalIP() {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal && net.address.startsWith('192.168.')) {
                return net.address;
            }
        }
    }
    return '127.0.0.1';
}

io.on('connection', (socket) => {
    const username = socket.handshake.query.username;
    if (!username) return;
    
    users.set(socket.id, { id: socket.id, username });
    io.emit('users', Array.from(users.values()));
    
    socket.on('message', (data) => {
        io.to(data.to).emit('message', { from: socket.id, fromName: username, data: data.data, to: data.to });
        socket.emit('message', { from: socket.id, fromName: username, data: data.data, to: data.to });
    });
    
    socket.on('file', (fileData) => {
        io.to(fileData.to).emit('file', { from: socket.id, fromName: username, data: fileData.data, filename: fileData.filename, filepath: `/uploads/${fileData.filename}`, to: fileData.to });
        socket.emit('file', { from: socket.id, fromName: username, data: fileData.data, filename: fileData.filename, filepath: `/uploads/${fileData.filename}`, to: fileData.to });
    });
    
    socket.on('signal', (data) => {
        socket.to(data.to).emit('signal', { from: socket.id, fromName: username, signal: data.signal });
    });
    
    socket.on('call-ended', (targetId) => {
        socket.to(targetId).emit('call-ended');
    });
    
    socket.on('disconnect', () => {
        users.delete(socket.id);
        io.emit('users', Array.from(users.values()));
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