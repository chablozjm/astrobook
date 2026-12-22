import { useEffect, useMemo, useRef, useState } from 'react';

const ZODIAC_SIGNS = [
  'Aries',       // Row 1, Left
  'Taurus',      // Row 1, Middle
  'Gemini',      // Row 1, Right
  'Cancer',      // Row 2, Left
  'Leo',         // Row 2, Middle
  'Virgo',       // Row 2, Right
  'Libra',       // Row 3, Left
  'Scorpio',     // Row 3, Middle
  'Sagittarius', // Row 3, Right
  'Capricorn',   // Row 4, Left
  'Aquarius',    // Row 4, Middle
  'Pisces',      // Row 4, Right
];

const HEADER_HEIGHT = 64;
const ROW_HEIGHT = 76; // Matches CSS .note-row height
const SCROLL_COMMIT_THRESHOLD = 8; // px scrolled before locking in the sign

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function generateMonthlyNotes(count) {
  const now = new Date();
  const notes = [];

  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const year = d.getFullYear();
    const monthIdx = d.getMonth();
    const isCurrentMonth = i === 0;

    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const dateLabel = isCurrentMonth
      ? 'This month'
      : `${SHORT_MONTHS[monthIdx]} ${lastDay}`;

    notes.push({
      id: `${year}-${monthIdx + 1}`,
      title: `${MONTH_NAMES[monthIdx]} ${year}`,
      date: dateLabel,
      preview: isCurrentMonth ? 'Schedule' : 'Monthly log',
    });
  }

  return notes;
}

export default function App() {
  const [fillerCount, setFillerCount] = useState(10);
  const [activeNote, setActiveNote] = useState(null);
  const [selectedSign, setSelectedSign] = useState('Aries');

  const listRef = useRef(null);
  const pendingSignRef = useRef(null);   // Set on touchstart, NOT yet locked
  const recordedSignRef = useRef(null);  // Locked in once scroll initiates
  const hasScrolledDownRef = useRef(false);
  const scrollEndTimerRef = useRef(null);

  useEffect(() => {
    const updateNoteCount = () => {
      const availableHeight = window.innerHeight - HEADER_HEIGHT;
      const rowsThatFit = Math.floor(availableHeight / ROW_HEIGHT);
      const count = Math.max(6, Math.min(20, rowsThatFit + 2));
      setFillerCount(count);
    };

    updateNoteCount();
    window.addEventListener('resize', updateNoteCount);
    return () => {
      window.removeEventListener('resize', updateNoteCount);
      if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    };
  }, []);

  const visibleNotes = useMemo(
    () => generateMonthlyNotes(fillerCount),
    [fillerCount]
  );

  // Record a *pending* sign when a finger lands on one of the first 4 rows
  const handleRowTouchStart = (rowIndex, e) => {
    if (recordedSignRef.current !== null) return;
    if (rowIndex < 0 || rowIndex > 3) return;

    const touch = e.touches ? e.touches[0] : e;
    const x = touch.clientX;
    const width = window.innerWidth;

    let col = 0; // Left third
    if (x >= (width * 2) / 3) col = 2; // Right third
    else if (x >= width / 3) col = 1; // Middle third

    const signIndex = rowIndex * 3 + col; // 0..11
    pendingSignRef.current = ZODIAC_SIGNS[signIndex];
  };

  // Clear pending sign if the user lifts without actually scrolling
  const handleRowTouchEnd = () => {
    if (!hasScrolledDownRef.current) {
      setTimeout(() => {
        if (!hasScrolledDownRef.current) {
          pendingSignRef.current = null;
        }
      }, 150);
    }
  };

  const handleScroll = () => {
    if (!listRef.current) return;
    const scrollTop = listRef.current.scrollTop;

    // 1. Commit the pending sign only once actual scrolling has started
    if (scrollTop >= SCROLL_COMMIT_THRESHOLD) {
      hasScrolledDownRef.current = true;
      if (recordedSignRef.current === null && pendingSignRef.current !== null) {
        recordedSignRef.current = pendingSignRef.current;
        pendingSignRef.current = null;
      }
    }

    // 2. Deliberate reset: only after having scrolled down, and when scroll settles at top
    if (scrollEndTimerRef.current) clearTimeout(scrollEndTimerRef.current);
    scrollEndTimerRef.current = setTimeout(() => {
      if (!listRef.current) return;
      const settledTop = listRef.current.scrollTop;
      if (hasScrolledDownRef.current && settledTop <= 2) {
        recordedSignRef.current = null;
        pendingSignRef.current = null;
        hasScrolledDownRef.current = false;
      }
    }, 100);
  };

  const openPredictionNote = () => {
    const signToShow = recordedSignRef.current || 'Aries';
    setSelectedSign(signToShow);
    setActiveNote({
      title: 'Prediction',
      date: 'today',
      body: `Your sign will be ${signToShow}.`,
    });
  };

  const goBackToList = () => {
    setActiveNote(null);
  };

  // Stealth full reset wired to the three-dots menu button
  const handleStealthReset = () => {
    if (scrollEndTimerRef.current) {
      clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = null;
    }

    pendingSignRef.current = null;
    recordedSignRef.current = null;
    hasScrolledDownRef.current = false;

    setSelectedSign('Aries');
    setActiveNote(null);

    requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
    });
  };

  const isDetailOpen = activeNote !== null;

  return (
    <div className="app-root">
      <style>{`
        * {
          box-sizing: border-box;
          -webkit-tap-highlight-color: transparent;
        }

        html,
        body,
        #root {
          margin: 0;
          padding: 0;
          width: 100vw;
          height: 100vh;
          overflow: hidden;
          background-color: #ffffff;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          user-select: none;
          -webkit-user-select: none;
        }

        .app-root {
          position: fixed;
          inset: 0;
          display: flex;
          flex-direction: column;
          background-color: #ffffff;
          color: #1f1f1f;
        }

        .app-header {
          height: ${HEADER_HEIGHT}px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 20px;
          padding-top: env(safe-area-inset-top, 0px);
          border-bottom: 1px solid #e2e2e7;
          background-color: #f4f4f6;
        }

        .header-title {
          font-size: 22px;
          font-weight: 700;
          color: #111111;
          letter-spacing: -0.02em;
        }

        .header-right {
          display: inline-flex;
          align-items: center;
          gap: 14px;
        }

        .header-back {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 16px;
          font-weight: 500;
          color: #3c4043;
          background: none;
          border: none;
          padding: 8px 0;
          cursor: pointer;
        }

        .header-count {
          font-size: 13px;
          color: #6e6e73;
        }

        .header-menu-btn {
          background: none;
          border: none;
          color: #5f6368;
          padding: 6px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }

        .header-menu-btn:active {
          opacity: 0.6;
        }

        .notes-view {
          flex: 1;
          display: flex;
          flex-direction: column;
          min-height: 0;
        }

        .notes-view.hidden {
          display: none;
        }

        .notes-list {
          flex: 1;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior-y: contain;
          padding-bottom: max(env(safe-area-inset-bottom, 0px), 96px);
        }

        .note-row {
          height: ${ROW_HEIGHT}px;
          padding: 0 20px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          border-bottom: 1px solid #ececef;
          background-color: #ffffff;
        }

        .note-row.clickable {
          cursor: pointer;
        }

        .note-row.clickable:active {
          background-color: #f5f5f7;
        }

        /* Distinct warm color-tint for the prediction note */
        .note-row.prediction-target {
          background-color: #fff9e8;
          border-left: 4px solid #fbbc04;
          padding-left: 16px;
          border-bottom: 1px solid #f2e3be;
        }

        .note-row.prediction-target:active {
          background-color: #fcf1ce;
        }

        .note-row-top {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          margin-bottom: 4px;
        }

        .note-row-title {
          font-size: 16px;
          font-weight: 600;
          color: #1c1c1e;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          padding-right: 12px;
        }

        .note-row-date {
          font-size: 12px;
          color: #8e8e93;
          flex-shrink: 0;
        }

        .note-row-preview {
          font-size: 14px;
          color: #6e6e73;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .note-detail {
          flex: 1;
          overflow-y: auto;
          padding: 22px 22px max(env(safe-area-inset-bottom, 0px), 24px);
          background-color: #ffffff;
        }

        .detail-meta {
          font-size: 12px;
          color: #8e8e93;
          margin-bottom: 10px;
        }

        .detail-title {
          font-size: 24px;
          font-weight: 600;
          color: #111111;
          margin: 0 0 16px;
          letter-spacing: -0.015em;
        }

.detail-body {
          font-size: 44px;
          font-weight: 600;
          line-height: 1.2;
          color: #111111;
          margin-top: 24px;
          letter-spacing: -0.02em;
        }

        .edit-fab {
          position: fixed;
          right: 20px;
          bottom: max(env(safe-area-inset-bottom, 0px), 24px);
          width: 48px;
          height: 48px;
          border-radius: 14px;
          background-color: #fbbc04;
          color: #202124;
          border: none;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
          cursor: default;
          z-index: 10;
        }
      `}</style>

      {/* List view stays mounted to preserve exact scroll position */}
      <div className={`notes-view${isDetailOpen ? ' hidden' : ''}`}>
        <header className="app-header">
          <span className="header-title">Notes</span>
          <div className="header-right">
            <span className="header-count">{visibleNotes.length + 1} notes</span>
            <button
              className="header-menu-btn"
              type="button"
              aria-label="More options"
              onClick={handleStealthReset}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
          </div>
        </header>

        <div
          ref={listRef}
          className="notes-list"
          onScroll={handleScroll}
        >
          {visibleNotes.map((note, idx) => (
            <div
              key={note.id}
              className="note-row"
              onTouchStart={(e) => handleRowTouchStart(idx, e)}
              onTouchEnd={handleRowTouchEnd}
            >
              <div className="note-row-top">
                <span className="note-row-title">{note.title}</span>
                <span className="note-row-date">{note.date}</span>
              </div>
              <div className="note-row-preview">{note.preview}</div>
            </div>
          ))}

          {/* Highlighted Prediction Note (warm tint, no pin icon) */}
          <div className="note-row prediction-target clickable" onClick={openPredictionNote}>
            <div className="note-row-top">
              <span className="note-row-title">Prediction</span>
              <span className="note-row-date">Today</span>
            </div>
            <div className="note-row-preview">Saved note</div>
          </div>
        </div>

        <button className="edit-fab" type="button" aria-label="New note">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
          </svg>
        </button>
      </div>

      {/* Prediction detail view */}
      {isDetailOpen && (
        <>
          <header className="app-header">
            <button className="header-back" type="button" onClick={goBackToList}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 18l-6-6 6-6" />
              </svg>
              <span>Notes</span>
            </button>
            <button
              className="header-menu-btn"
              type="button"
              aria-label="More options"
              onClick={handleStealthReset}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>
          </header>

          <main className="note-detail">
            <div className="detail-meta">Edited {activeNote.date}</div>
            <h1 className="detail-title">{activeNote.title}</h1>
            <div className="detail-body">
              {selectedSign}
            </div>
          </main>
        </>
      )}
    </div>
  );
}