module.exports = function(io) {
    const users = new Map();

    io.on('connection', (socket) => {
        socket.on('register', (username) => {
            socket.username = username;
            users.set(socket.id, { username, id: socket.id });
            
            const userList = Array.from(users.values()).map(u => ({
                username: u.username,
                id: u.id
            }));
            io.emit('users-list', userList);
        });

        socket.on('signal', (data) => {
            socket.to(data.target).emit('signal', {
                signal: data.signal,
                from: socket.id,
                username: socket.username
            });
        });

        socket.on('disconnect', () => {
            users.delete(socket.id);
            const userList = Array.from(users.values()).map(u => ({
                username: u.username,
                id: u.id
            }));
            io.emit('users-list', userList);
        });
    });
};