import {useEffect, useState} from 'react';

const WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function formatDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const weekday = WEEKDAYS[date.getDay()];
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${weekday}, ${dd}/${mm}`;
}

function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function sortBookings(list) {
  return [...list].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.id - b.id,
  );
}

export default function MyBookings({onBookRoom}) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmingId, setConfirmingId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [editStartTime, setEditStartTime] = useState('');
  const [editEndTime, setEditEndTime] = useState('');
  const [editError, setEditError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/bookings?owner=Nam')
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được danh sách lịch');
        return response.json();
      })
      .then((data) => {
        if (active) {
          setBookings(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err.message);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const cancelBooking = async (id) => {
    setCancellingId(id);
    setError('');
    try {
      const response = await fetch(`/api/bookings/${id}/cancel`, {method: 'PATCH'});
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Không thể hủy lịch');
      }
      setBookings((prev) => prev.filter((item) => item.id !== id));
      setConfirmingId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setCancellingId(null);
    }
  };

  const startEditing = (booking) => {
    setConfirmingId(null);
    setEditingId(booking.id);
    setEditStartTime(booking.startTime);
    setEditEndTime(booking.endTime);
    setEditError('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditError('');
  };

  const saveTimeChange = async (event, id) => {
    event.preventDefault();
    if (!editStartTime || !editEndTime) {
      setEditError('Vui lòng chọn đầy đủ giờ bắt đầu và giờ kết thúc.');
      return;
    }
    if (editEndTime <= editStartTime) {
      setEditError('Giờ kết thúc phải sau giờ bắt đầu.');
      return;
    }

    setSavingId(id);
    setEditError('');
    setError('');
    try {
      const response = await fetch(`/api/bookings/${id}/reschedule`, {
        method: 'PATCH',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({startTime: editStartTime, endTime: editEndTime}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || 'Không thể đổi giờ lịch đặt phòng.');
      }
      setBookings((prev) => sortBookings(prev.map((item) => (item.id === id ? result.booking : item))));
      setEditingId(null);
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  if (loading) {
    return <p className="status-text">Đang tải lịch đặt phòng...</p>;
  }

  const trimmedQuery = searchQuery.trim();
  const normalizedQuery = normalizeText(trimmedQuery);
  const filteredBookings = normalizedQuery
    ? bookings.filter((booking) => {
        const searchable = [
          booking.title,
          booking.roomName,
          booking.date,
          formatDate(booking.date),
          `${booking.startTime}–${booking.endTime}`,
          `${booking.startTime}-${booking.endTime}`,
        ].join(' ');
        return normalizeText(searchable).includes(normalizedQuery);
      })
    : bookings;

  return (
    <section className="my-bookings">
      {error && <p className="error-text">{error}</p>}
      {bookings.length === 0 ? (
        <div className="empty-state">
          <p>Bạn chưa có lịch đặt phòng nào.</p>
          <button type="button" className="btn-primary" onClick={onBookRoom}>
            Đặt phòng
          </button>
        </div>
      ) : (
        <>
          <div className="booking-search">
            <input
              type="search"
              className="booking-search-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Tìm theo nội dung, phòng, ngày hoặc giờ..."
              aria-label="Tìm kiếm lịch đặt phòng"
            />
            {searchQuery && (
              <button
                type="button"
                className="btn-secondary booking-search-clear"
                onClick={() => setSearchQuery('')}
              >
                Xóa
              </button>
            )}
          </div>
          {filteredBookings.length === 0 ? (
            <div className="empty-state">
              <p>Không tìm thấy lịch đặt phòng phù hợp với &ldquo;{trimmedQuery}&rdquo;.</p>
              <button type="button" className="btn-secondary" onClick={() => setSearchQuery('')}>
                Xóa tìm kiếm
              </button>
            </div>
          ) : (
            <div className="booking-list">
              {filteredBookings.map((booking) => {
                const isEditing = editingId === booking.id;
                const isConfirming = confirmingId === booking.id;

                return (
                  <article key={booking.id} className="booking-card">
                    <div className="booking-card-main">
                      <div className="booking-info">
                        <h2 className="booking-title">{booking.title}</h2>
                        <p className="booking-room">{booking.roomName}</p>
                        <p className="booking-time">
                          {formatDate(booking.date)} · {booking.startTime}–{booking.endTime}
                        </p>
                      </div>
                      <div className="booking-actions">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={cancellingId === booking.id}
                              onClick={() => cancelBooking(booking.id)}
                            >
                              Chắc chắn hủy
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={cancellingId === booking.id}
                              onClick={() => setConfirmingId(null)}
                            >
                              Giữ lại
                            </button>
                          </>
                        ) : (
                          !isEditing && (
                            <>
                              <button
                                type="button"
                                className="btn-secondary"
                                onClick={() => startEditing(booking)}
                              >
                                Đổi giờ
                              </button>
                              <button
                                type="button"
                                className="btn-secondary"
                                onClick={() => {
                                  setEditingId(null);
                                  setEditError('');
                                  setConfirmingId(booking.id);
                                }}
                              >
                                Hủy lịch
                              </button>
                            </>
                          )
                        )}
                      </div>
                    </div>
                    {isEditing && (
                      <form className="booking-edit-form" onSubmit={(event) => saveTimeChange(event, booking.id)}>
                        <div className="booking-edit-fields">
                          <label>
                            Từ
                            <input
                              type="time"
                              value={editStartTime}
                              onChange={(event) => setEditStartTime(event.target.value)}
                            />
                          </label>
                          <label>
                            Đến
                            <input
                              type="time"
                              value={editEndTime}
                              onChange={(event) => setEditEndTime(event.target.value)}
                            />
                          </label>
                        </div>
                        {editError && <p className="booking-edit-error">{editError}</p>}
                        <div className="booking-edit-actions">
                          <button type="submit" className="btn-primary" disabled={savingId === booking.id}>
                            {savingId === booking.id ? 'Đang lưu...' : 'Lưu giờ'}
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            disabled={savingId === booking.id}
                            onClick={cancelEditing}
                          >
                            Đóng
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
