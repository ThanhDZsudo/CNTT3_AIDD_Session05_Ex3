import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {db} from './db.js';

const send = (response, status, body) => {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  response.end(JSON.stringify(body));
};

const readJson = async (request) => {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw);
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const BOOKING_SELECT = `
  SELECT b.id, b.room_id AS roomId, r.name AS roomName, b.owner, b.title,
         b.date, b.start_time AS startTime, b.end_time AS endTime
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
`;

export function createApiServer() {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/api/rooms') {
        return send(response, 200, db.prepare('SELECT * FROM rooms').all());
      }
      if (request.method === 'GET' && url.pathname === '/api/bookings') {
        const owner = url.searchParams.get('owner');
        const baseQuery = `${BOOKING_SELECT} WHERE b.cancelled_at IS NULL`;
        const rows = owner
          ? db.prepare(`${baseQuery} AND b.owner = ? ORDER BY b.date ASC, b.start_time ASC`).all(owner)
          : db.prepare(`${baseQuery} ORDER BY b.date ASC, b.start_time ASC`).all();
        return send(response, 200, rows);
      }
      if (request.method === 'POST' && url.pathname === '/api/bookings') {
        let body;
        try {
          body = await readJson(request);
        } catch {
          return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
        }
        const {roomId, owner, title, date, startTime, endTime} = body || {};
        if (!roomId || !owner || !title || !date || !startTime || !endTime || endTime <= startTime) {
          return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
        }
        const clash = db
          .prepare('SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND start_time < ? AND end_time > ?')
          .get(roomId, date, endTime, startTime);
        if (clash) return send(response, 409, {error: 'Phòng đã có người đặt trong giờ này'});
        db.prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)').run(
          roomId, owner, title, date, startTime, endTime,
        );
        return send(response, 201, {ok: true});
      }
      const cancelMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/cancel$/);
      if (request.method === 'PATCH' && cancelMatch) {
        const id = Number(cancelMatch[1]);
        const result = db
          .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
          .run(new Date().toISOString(), id);
        if (result.changes === 0) {
          return send(response, 404, {error: 'Không tìm thấy'});
        }
        return send(response, 200, {ok: true});
      }
      const rescheduleMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/reschedule$/);
      if (request.method === 'PATCH' && rescheduleMatch) {
        const id = Number(rescheduleMatch[1]);
        let body;
        try {
          body = await readJson(request);
        } catch {
          return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
        }
        const {startTime, endTime} = body || {};
        if (
          typeof startTime !== 'string' ||
          typeof endTime !== 'string' ||
          !TIME_PATTERN.test(startTime) ||
          !TIME_PATTERN.test(endTime)
        ) {
          return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
        }
        if (endTime <= startTime) {
          return send(response, 400, {error: 'Giờ kết thúc phải sau giờ bắt đầu'});
        }

        db.exec('BEGIN IMMEDIATE');
        try {
          const existing = db
            .prepare('SELECT * FROM bookings WHERE id = ? AND cancelled_at IS NULL')
            .get(id);
          if (!existing) {
            db.exec('ROLLBACK');
            return send(response, 404, {error: 'Không tìm thấy'});
          }

          if (existing.start_time === startTime && existing.end_time === endTime) {
            const currentBooking = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
            db.exec('ROLLBACK');
            return send(response, 200, {ok: true, booking: currentBooking});
          }

          const clash = db
            .prepare(
              'SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND id != ? AND start_time < ? AND end_time > ?',
            )
            .get(existing.room_id, existing.date, id, endTime, startTime);
          if (clash) {
            db.exec('ROLLBACK');
            return send(response, 409, {error: 'Phòng đã có người đặt trong giờ này'});
          }

          const cancelledAt = new Date().toISOString();
          db.prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL').run(cancelledAt, id);

          const inserted = db
            .prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)')
            .run(existing.room_id, existing.owner, existing.title, existing.date, startTime, endTime);

          const booking = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(Number(inserted.lastInsertRowid));
          db.exec('COMMIT');
          return send(response, 200, {ok: true, booking});
        } catch (err) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // Transaction may already be inactive
          }
          throw err;
        }
      }
      return send(response, 404, {error: 'Không tìm thấy'});
    } catch {
      if (!response.headersSent) {
        return send(response, 500, {error: 'Đã xảy ra lỗi hệ thống'});
      }
    }
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase();
if (isMain) {
  const port = Number(process.env.PORT || 5191);
  createApiServer().listen(port, () => console.log(`API: http://localhost:${port}`));
}
