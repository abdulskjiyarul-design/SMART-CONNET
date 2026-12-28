const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
// CORS is open so a Capacitor app can connect from its own origin.
const io = new Server(server, { cors: { origin: true } });

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));

const iceServers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
if (process.env.TURN_URL) {
  iceServers.push({
    urls: process.env.TURN_URL.split(','),
    username: process.env.TURN_USERNAME,
    credential: process.env.TURN_CREDENTIAL
  });
}

const rooms = new Map(); // password -> { peers:Set, sharer:id|null }

io.on('connection', socket => {
  let key = null, tries = 0;
  const status = () => {
    const r = rooms.get(key);
    if (r) io.to(key).emit('room', { count: r.peers.size, sharer: r.sharer });
  };
  const leave = () => {
    const r = rooms.get(key);
    if (!r) return;
    r.peers.delete(socket.id);
    if (r.sharer === socket.id) r.sharer = null;
    socket.leave(key);
    if (r.peers.size) status(); else rooms.delete(key);
    key = null;
  };

  socket.on('join', (password, reply) => {
    if (typeof reply !== 'function') return;
    if (++tries > 20) return reply({ error: 'Too many attempts. Reload the page.' });
    if (typeof password !== 'string' || password.length < 6 || password.length > 64)
      return reply({ error: 'Use a password of 6 to 64 characters.' });
    leave();
    const r = rooms.get(password) || { peers: new Set(), sharer: null };
    if (r.peers.size >= 2) return reply({ error: 'This room already has two devices.' });
    key = password;
    rooms.set(key, r);
    r.peers.add(socket.id);
    socket.join(key);
    tries = 0;
    reply({ iceServers });
    status();
  });

  socket.on('share', on => {
    const r = rooms.get(key);
    if (!r) return;
    if (on) r.sharer = socket.id;
    else if (r.sharer === socket.id) r.sharer = null;
    status();
  });

  socket.on('signal', data => { if (key) socket.to(key).emit('signal', data); });
  socket.on('leave', leave);
  socket.on('disconnect', leave);
});

server.listen(process.env.PORT || 3000, '0.0.0.0', () => console.log('Smart Connect running'));
