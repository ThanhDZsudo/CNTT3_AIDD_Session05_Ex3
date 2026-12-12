import {db} from './db.js';

console.table(db.prepare('SELECT * FROM bookings ORDER BY id').all());
