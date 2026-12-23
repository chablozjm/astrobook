import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';

const ZODIAC_SIGNS = [
  'ARIES',       // Row 1, Left
  'TAURUS',      // Row 1, Middle
  'GEMINI',      // Row 1, Right
  'CANCER',      // Row 2, Left
  'LEO',         // Row 2, Middle
  'VIRGO',       // Row 2, Right
  'LIBRA',       // Row 3, Left
  'SCORPIO',     // Row 3, Middle
  'SAGITTARIUS', // Row 3, Right
  'CAPRICORN',   // Row 4, Left
  'AQUARIUS',    // Row 4, Middle
  'PISCES',      // Row 4, Right
];

const HEADER_HEIGHT = 64;
const ROW_HEIGHT = 76; // Matches CSS --row-height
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
  const [selectedSign, setSelectedSign] = useState(null);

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
    // Do nothing if no input has been recorded yet
    if (recordedSignRef.current === null) return;

    const signToShow = recordedSignRef.current;
    setSelectedSign(signToShow);
    setActiveNote({
      title: 'Prediction',
      date: 'today',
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

    setSelectedSign(null);
    setActiveNote(null);

    requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = 0;
      }
    });
  };

  const isDetailOpen = activeNote !== null;

  return (
    <div
      className="app-root"
      style={{
        '--header-height': `${HEADER_HEIGHT}px`,
        '--row-height': `${ROW_HEIGHT}px`,
      }}
    >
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
          <div
            className="note-row prediction-target clickable"
            onClick={openPredictionNote}
          >
            <div className="note-row-top">
              <span className="note-row-title">Prediction</span>
              <span className="note-row-date">Today</span>
            </div>
            <div className="note-row-preview">Saved note</div>
          </div>
        </div>

        <button className="edit-fab" type="button" aria-label="New note">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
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
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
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