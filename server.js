// Last Survivor — two-player co-op relay server (Node.js 18+)
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, transports: ['websocket', 'polling'], maxHttpBufferSize: 1e6 });
const rooms = new Map();
const makeCode = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const cleanName = v => String(v || 'بازیکن').replace(/[<>]/g, '').trim().slice(0, 18) || 'بازیکن';
const publicRoom = r => ({ code:r.code, host:r.host, players:[...r.players.values()].map(p=>({id:p.id,name:p.name,ready:p.ready})), started:r.started });
io.on('connection', socket => {
 let roomCode = null;
 socket.on('room:create', data => {
  if (roomCode) return;
  let code; do code = makeCode(); while (rooms.has(code));
  const room = { code, host:socket.id, players:new Map(), started:false };
  rooms.set(code, room); roomCode = code;
  room.players.set(socket.id, { id:socket.id, name:cleanName(data?.name), ready:false });
  socket.join(code); socket.emit('room:joined', publicRoom(room));
 });
 socket.on('room:join', data => {
  if (roomCode) return;
  const room = rooms.get(String(data?.code || '').trim().toUpperCase());
  if (!room) return socket.emit('room:error', 'اتاق پیدا نشد. کد را بررسی کن.');
  if (room.started) return socket.emit('room:error', 'این بازی شروع شده است.');
  if (room.players.size >= 2) return socket.emit('room:error', 'ظرفیت اتاق تکمیل است.');
  roomCode = room.code; room.players.set(socket.id, { id:socket.id, name:cleanName(data?.name), ready:false });
  socket.join(roomCode); io.to(roomCode).emit('room:update', publicRoom(room));
 });
 socket.on('player:ready', () => {
  const room = rooms.get(roomCode); if (!room) return;
  const player = room.players.get(socket.id); if (player) player.ready = true;
  io.to(roomCode).emit('room:update', publicRoom(room));
  if (room.players.size === 2 && [...room.players.values()].every(p => p.ready)) {
   room.started = true;
   for (const p of room.players.values()) io.to(p.id).emit('game:start', {host:p.id === room.host});
  }
 });
 socket.on('player:state', data => {
  const room = rooms.get(roomCode); if (!room?.started || !room.players.has(socket.id)) return;
  const num = (v, fallback=0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  socket.to(roomCode).emit('player:state', {x:Math.max(0,Math.min(2400,num(data?.x))),y:Math.max(0,Math.min(2400,num(data?.y))),face:num(data?.face),hp:Math.max(0,Math.min(10000,num(data?.hp))),wave:Math.max(0,Math.min(100000,num(data?.wave))),hero:Math.max(0,Math.min(3,num(data?.hero))),name:cleanName(data?.name)});
 });
 // Host is authoritative for zombie positions, wave/spawn state and health snapshots.
 socket.on('world:state', data => {
  const room = rooms.get(roomCode); if (!room?.started || room.host !== socket.id || !data || !Array.isArray(data.zombies)) return;
  const zombies = data.zombies.slice(0,140).map(z => ({id:Number(z.id)||0,i:Math.max(0,Math.min(30,Number(z.i)||0)),x:Math.max(0,Math.min(2400,Number(z.x)||0)),y:Math.max(0,Math.min(2400,Number(z.y)||0)),hp:Math.max(0,Math.min(1e6,Number(z.hp)||0)),max:Math.max(1,Math.min(1e6,Number(z.max)||1)),a:Number(z.a)||0,p:Number(z.p)||0,kx:Number(z.kx)||0,ky:Number(z.ky)||0,fuse:Number(z.fuse)||0,cd:Number(z.cd)||0,bite:Number(z.bite)||0,flash:Number(z.flash)||0,dead:!!z.dead,tilt:Number(z.tilt)||0,orb:Number(z.orb)||0}));
  socket.to(roomCode).emit('world:state',{wave:Math.max(0,Number(data.wave)||0),queue:Array.isArray(data.queue)?data.queue.slice(0,1000):[],wait:Math.max(0,Math.min(10,Number(data.wait)||0)),total:Math.max(0,Number(data.total)||0),zombies});
 });
 // Guest attacks are forwarded only to host; host's next snapshot distributes the result.
 socket.on('zombie:hit', h => {
  const room = rooms.get(roomCode); if (!room?.started || room.host === socket.id || !h) return;
  io.to(room.host).emit('zombie:hit',{id:Number(h.id)||0,damage:Math.max(0,Math.min(500,Number(h.damage)||0)),kx:Math.max(-1000,Math.min(1000,Number(h.kx)||0)),ky:Math.max(-1000,Math.min(1000,Number(h.ky)||0))});
 });
 socket.on('disconnect', () => {
  if (!roomCode) return;
  const room = rooms.get(roomCode); if (!room) return;
  room.players.delete(socket.id);
  if (!room.players.size) rooms.delete(roomCode);
  else { if(room.host===socket.id) room.host=[...room.players.keys()][0]; room.started=false; for (const p of room.players.values()) p.ready=false; io.to(roomCode).emit('room:update', publicRoom(room)); io.to(roomCode).emit('player:left'); }
 });
});
app.get('/', (_, res) => res.type('text').send('Last Survivor co-op server is running.'));
app.get('/health', (_, res) => res.json({ok:true,rooms:rooms.size}));
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`Last Survivor co-op server listening on ${PORT}`));
